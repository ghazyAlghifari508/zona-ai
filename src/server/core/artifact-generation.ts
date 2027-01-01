import type { ModelMessage } from 'ai'
import { streamText } from 'ai'
import { and, eq, inArray } from 'drizzle-orm'
import { nineRouter } from '../../lib/ai/9router'
import {
  ARTIFACT_ASSISTANT_TEXT_MAX_BYTES,
  ArtifactGenerationProtocolError,
  createArtifactGenerationParser,
} from '../../lib/ai/artifact-generation-protocol'
import {
  type ArtifactStreamEvent,
  encodeArtifactSseEvent,
  parseArtifactStreamEvent,
} from '../../lib/ai/artifact-stream'
import {
  refundCredits,
  reserveGenerationBatchCredits,
} from '../../lib/ai/credits'
import { withInferenceCapacity } from '../../lib/ai/inference-capacity'
import type { ArtifactKind } from '../../lib/artifacts/contracts'
import { checkUserNotBanned } from '../../lib/auth/admin-guard'
import { getAuthSession } from '../../lib/auth/session'
import {
  artifactKindForSkill,
  skillSupportsCompare,
} from '../../lib/chat/skills'
import { db } from '../../lib/db/index'
import {
  attachments,
  comparisonRuns,
  conversations,
  generationRuns,
  messages,
  usageRecords,
} from '../../lib/db/schema'
import {
  createDesignRevisionProfile,
  prepareDesignRevision,
} from '../../lib/design/revision-profile.server'
import { env } from '../../lib/env.server'
import type { PartialResponseSnapshot } from '../../lib/generative-ui/partial-response'
import { retrieveContext } from '../../lib/rag/retrieve'
import { enforceRateLimit } from '../../lib/security/rate-limit'
import { RATE_LIMIT_WINDOW_MS } from '../../lib/utils/constants'
import {
  AppError,
  throwZonaError,
  type UsageLike,
} from '../../lib/utils/errors'
import { logServerFailure } from '../../lib/utils/server-log'
import type {
  ArtifactOperation,
  CompareArtifactInput,
} from '../../lib/utils/validation'
import { finalizeArtifactVersion } from './artifact-finalization'
import {
  buildMentionContext,
  loadArtifactMentionSources,
  persistArtifactMentions,
  type ResolvedArtifactMention,
  resolveArtifactMentions,
} from './artifact-mentions'
import {
  planArtifactOperations,
  planCompareArtifactOperations,
} from './artifact-operations'
import type { ArtifactProfile } from './artifact-profiles'
import {
  getOwnedArtifact,
  getOwnedArtifactVersion,
} from './artifact-repository'
import { readArtifactVersionContentCore } from './artifact-workspace'
import { autoTitleConversation, controllers } from './chat'
import {
  assertConversationMessageLimit,
  checkConversationMessageLimit,
} from './conversation-limits'
import { getAccountPlanAndCredits } from './entitlement'
import { buildModelHistory } from './history'
import { requireVisionCapable, resolveInferenceModel } from './inference-model'

if (typeof window !== 'undefined') {
  throw new Error('src/server/core/artifact-generation.ts is server-only')
}

function extractMentions(operation: ArtifactOperation) {
  if (operation.type === 'revise') {
    return [
      ...operation.targets.map((t) => ({
        ...t,
        mode: t.mode ?? ('revise' as const),
      })),
      ...(operation.context ?? []).map((c) => ({
        ...c,
        mode: c.mode ?? ('context' as const),
      })),
    ]
  }
  return (operation.context ?? []).map((c) => ({
    ...c,
    mode: c.mode ?? ('context' as const),
  }))
}

export type ArtifactLifecyclePhase =
  | 'accepted'
  | 'first-delta'
  | 'validation'
  | 'saving'
  | 'terminal'

export type ArtifactLifecycleEvent = {
  generationId: string
  conversationId?: string
  messageId?: string
  artifactId?: string
  versionId?: string
  operation: 'create' | 'revise' | 'fork'
  kind: ArtifactKind
  phase: ArtifactLifecyclePhase
  byteSize?: number
  version?: number
  status?: 'completed' | 'failed' | 'cancelled' | 'streaming'
  code?: string
  latencyMs?: number
  timeToFirstTokenMs?: number | null
  finalizationDurationMs?: number
  inputTokens?: number
  outputTokens?: number
  totalTokens?: number
  mentionCount?: number
  revisionCount?: number
  contextCount?: number
  fanOut?: number
}

export function logArtifactLifecycle(event: ArtifactLifecycleEvent): void {
  console.info(`[ARTIFACT_LIFECYCLE] ${JSON.stringify(event)}`)
}

export async function finalizeTerminalRun({
  genId,
  status,
  error,
  partial,
}: {
  genId: string
  status: 'completed' | 'failed' | 'cancelled'
  error?: { message: string; code?: string } | null
  /** Output streamed before the run ended, written with the status change. */
  partial?: PartialResponseSnapshot | null
}): Promise<boolean> {
  const rows = await db
    .update(generationRuns)
    .set({
      status,
      error,
      completedAt: new Date(),
      ...(partial
        ? {
            content: partial.text,
            contentParts: partial.parts.length > 0 ? partial.parts : null,
          }
        : {}),
    })
    .where(
      and(eq(generationRuns.id, genId), eq(generationRuns.status, 'streaming')),
    )
    .returning({ id: generationRuns.id })
  return rows.length === 1
}

async function refundOnce({
  userId,
  genId,
  modelId,
  amount,
  status,
}: {
  userId: string
  genId: string
  modelId: string
  amount: number
  status: 'failed' | 'cancelled'
}): Promise<void> {
  const won = await finalizeTerminalRun({ genId, status })
  if (!won) return
  await refundCredits({ userId, generationRunId: genId, modelId, amount })
}

export type ArtifactWorkerInput = {
  signal?: AbortSignal
  turn?: Promise<void>
  onSettled?: () => void
  profile: ArtifactProfile
  operation: 'create' | 'revise' | 'fork'
  userId: string
  convId: string
  assistantMsgId: string
  genId: string
  modelId: string
  routerModelId: string
  comparisonRunId?: string
  routingReason?: string
  cost: number
  userContent: string
  aiMessages: ModelMessage[]
  systemPrompt: string
  startTime: number
  artifactId?: string
  sourceArtifactId?: string
  sourceVersionId?: string
  expectedCurrentVersionId?: string
  fanOut?: number
  revisionCount?: number
  contextCount?: number
  mentionCount?: number
}

// cast boundary: AI SDK StreamTextResult version variance — finishReason is a
// promise on current SDK shapes; resolve defensively without failing the run.
async function readFinishReason(result: unknown): Promise<string | null> {
  const shaped = result as { finishReason?: Promise<unknown> }
  if (!shaped?.finishReason) return null
  try {
    const value = await shaped.finishReason
    return typeof value === 'string' && value.length > 0 ? value : null
  } catch {
    return null
  }
}

export async function executeArtifactGeneration(
  input: ArtifactWorkerInput,
): Promise<Response> {
  const {
    profile,
    operation,
    userId,
    convId,
    assistantMsgId,
    genId,
    modelId,
    routerModelId,
    routingReason,
    cost,
    userContent,
    aiMessages,
    systemPrompt,
    startTime,
  } = input

  const abortController = new AbortController()
  const signal = input.signal
    ? AbortSignal.any([input.signal, abortController.signal])
    : abortController.signal
  controllers.set(genId, abortController)

  const encoder = new TextEncoder()

  const eventScope: {
    comparisonRunId?: string
    sourceArtifactId?: string
    sourceVersionId?: string
    designFrameIds?: string[]
  } = {}
  if (input.comparisonRunId) eventScope.comparisonRunId = input.comparisonRunId
  if (input.sourceArtifactId)
    eventScope.sourceArtifactId = input.sourceArtifactId
  if (input.sourceVersionId) eventScope.sourceVersionId = input.sourceVersionId
  if (profile.designRevisionFrameIds)
    eventScope.designFrameIds = profile.designRevisionFrameIds

  logArtifactLifecycle({
    generationId: genId,
    conversationId: convId,
    messageId: assistantMsgId,
    operation,
    kind: profile.kind,
    phase: 'accepted',
    status: 'streaming',
    fanOut: input.fanOut,
    revisionCount: input.revisionCount,
    contextCount: input.contextCount,
    mentionCount: input.mentionCount,
  })

  const sseStream = new ReadableStream({
    async start(controller) {
      const sendEvent = (event: ArtifactStreamEvent) => {
        try {
          const parsed = parseArtifactStreamEvent({ ...event, ...eventScope })
          controller.enqueue(encoder.encode(encodeArtifactSseEvent(parsed)))
        } catch {}
      }

      const failInvalid = (reason: {
        phase: 'validation' | 'incomplete' | 'oversize'
        issues?: string[]
        contentLength: number
        finishReason?: string | null
      }) => {
        console.warn(
          `[ARTIFACT_DIAG] stage=${reason.phase} kind=${profile.kind} modelId=${modelId} routerModelId=${routerModelId} genId=${genId} finishReason=${reason.finishReason ?? 'n/a'} contentLength=${reason.contentLength} issues=${reason.issues?.join(',') ?? 'none'}`,
        )
        return (async () => {
          const message =
            reason.phase === 'validation'
              ? profile.validationErrorMessage
              : profile.incompleteMessage
          const won = await finalizeTerminalRun({
            genId,
            status: 'failed',
            error: { message, code: 'ERR-016' },
          })
          if (won) {
            await refundCredits({
              userId,
              generationRunId: genId,
              modelId,
              amount: cost,
            })
          }
          logArtifactLifecycle({
            generationId: genId,
            conversationId: convId,
            messageId: assistantMsgId,
            operation,
            kind: profile.kind,
            phase: 'terminal',
            status: 'failed',
            code: 'ERR-016',
            byteSize: reason.contentLength,
            latencyMs: Date.now() - startTime,
          })
          sendEvent({
            type: 'artifact-status',
            generationId: genId,
            modelId,
            kind: profile.kind,
            operation,
            phase: 'failed',
            message,
          })
          sendEvent({
            type: 'artifact-error',
            generationId: genId,
            modelId,
            kind: profile.kind,
            operation,
            code: 'ERR-016',
            retryable: true,
            message,
          })
          sendEvent({
            type: 'artifact-done',
            generationId: genId,
            modelId,
            kind: profile.kind,
            operation,
            status: 'failed',
            messageId: assistantMsgId,
            conversationId: convId,
          })
          controller.close()
        })()
      }

      sendEvent({
        type: 'artifact-status',
        generationId: genId,
        modelId,
        kind: profile.kind,
        operation,
        phase: 'preparing',
      })

      let firstTokenAt: number | null = null
      let fullText = ''
      let rawOpeningText = ''
      let currentSection: string | undefined
      let sentGenerating = false
      let oversize = false
      let firstDeltaLogged = false
      const markGenerating = (section?: string) => {
        if (section && section !== currentSection) {
          currentSection = section
          sentGenerating = true
          sendEvent({
            type: 'artifact-status',
            generationId: genId,
            modelId,
            kind: profile.kind,
            operation,
            phase: 'generating',
            section,
          })
          return
        }
        if (sentGenerating) return
        sentGenerating = true
        sendEvent({
          type: 'artifact-status',
          generationId: genId,
          modelId,
          kind: profile.kind,
          operation,
          phase: 'generating',
        })
      }
      const parser = createArtifactGenerationParser(
        (text) => {
          markGenerating()
          sendEvent({
            type: 'artifact-assistant-text-delta',
            generationId: genId,
            modelId,
            kind: profile.kind,
            operation,
            text,
          })
        },
        (text) => {
          if (oversize) return
          fullText += text
          if (Buffer.byteLength(fullText, 'utf8') > profile.maxBytes) {
            oversize = true
            return
          }
          markGenerating(profile.detectSection(fullText))
        },
        profile.maxBytes,
      )

      try {
        await input.turn
        signal.throwIfAborted()
        const result = streamText({
          model: nineRouter(routerModelId),
          system: systemPrompt,
          messages: aiMessages,
          abortSignal: signal,
          onChunk: () => {
            if (firstTokenAt === null) firstTokenAt = Date.now()
          },
        })

        const reader = result.textStream.getReader()
        try {
          while (true) {
            const { done, value } = await reader.read()
            if (done) break
            if (firstTokenAt === null) firstTokenAt = Date.now()
            if (
              Buffer.byteLength(rawOpeningText, 'utf8') <
              ARTIFACT_ASSISTANT_TEXT_MAX_BYTES
            ) {
              rawOpeningText += value
            }
            if (!firstDeltaLogged) {
              firstDeltaLogged = true
              logArtifactLifecycle({
                generationId: genId,
                conversationId: convId,
                messageId: assistantMsgId,
                operation,
                kind: profile.kind,
                phase: 'first-delta',
                status: 'streaming',
                latencyMs: Date.now() - startTime,
                timeToFirstTokenMs: firstTokenAt
                  ? firstTokenAt - startTime
                  : null,
              })
            }
            try {
              parser.push(value)
            } catch (error) {
              if (!(error instanceof ArtifactGenerationProtocolError)) {
                throw error
              }
              await reader.cancel()
              throw error
            }
            if (oversize) {
              try {
                abortController.abort()
                await reader.cancel()
              } catch {}
              break
            }
          }
        } finally {
          try {
            reader.releaseLock()
          } catch {}
        }

        if (signal.aborted && !oversize) {
          await refundOnce({
            userId,
            genId,
            modelId,
            amount: cost,
            status: 'cancelled',
          })
          logArtifactLifecycle({
            generationId: genId,
            conversationId: convId,
            messageId: assistantMsgId,
            operation,
            kind: profile.kind,
            phase: 'terminal',
            status: 'cancelled',
            latencyMs: Date.now() - startTime,
          })
          sendEvent({
            type: 'artifact-status',
            generationId: genId,
            modelId,
            kind: profile.kind,
            operation,
            phase: 'cancelled',
            message: profile.cancelledMessage,
          })
          sendEvent({
            type: 'artifact-done',
            generationId: genId,
            modelId,
            kind: profile.kind,
            operation,
            status: 'cancelled',
            messageId: assistantMsgId,
            conversationId: convId,
          })
          controller.close()
          return
        }

        const finishReason = await readFinishReason(result)

        logArtifactLifecycle({
          generationId: genId,
          conversationId: convId,
          messageId: assistantMsgId,
          operation,
          kind: profile.kind,
          phase: 'validation',
          status: 'streaming',
          byteSize: Buffer.byteLength(fullText, 'utf8'),
        })
        sendEvent({
          type: 'artifact-status',
          generationId: genId,
          modelId,
          kind: profile.kind,
          operation,
          phase: 'validating',
        })

        if (oversize || finishReason === 'length') {
          await failInvalid({
            phase: oversize ? 'oversize' : 'incomplete',
            contentLength: fullText.length,
            finishReason,
          })
          return
        }
        let assistantText = ''
        let protocolIssue: string | null = null
        try {
          const output = parser.finish()
          assistantText = output.assistantText
          fullText = output.artifactText
        } catch (error) {
          const issue =
            error instanceof ArtifactGenerationProtocolError
              ? error.code
              : 'invalid-envelope'
          const trimmedOpening = rawOpeningText.trimStart()
          if (
            !profile.buildCorrectionSystemPrompt ||
            issue === 'artifact-oversized' ||
            issue === 'assistant-text-oversized' ||
            !trimmedOpening ||
            trimmedOpening.startsWith('```') ||
            trimmedOpening.startsWith('~~~') ||
            /^[[{<]/.test(trimmedOpening)
          ) {
            await failInvalid({
              phase: 'validation',
              issues: [issue],
              contentLength: fullText.length,
              finishReason,
            })
            return
          }
          protocolIssue = issue
          assistantText = rawOpeningText
            .slice(0, ARTIFACT_ASSISTANT_TEXT_MAX_BYTES)
            .trim()
          fullText = rawOpeningText
        }
        const validation = protocolIssue
          ? { valid: false, issues: [protocolIssue] }
          : profile.validate(fullText)
        let validatedText = fullText
        let correctionResult: ReturnType<typeof streamText> | null = null
        let correctionFinishReason: string | null = null
        if (!validation.valid && profile.buildCorrectionSystemPrompt) {
          sendEvent({
            type: 'artifact-status',
            generationId: genId,
            modelId,
            kind: profile.kind,
            operation,
            phase: 'generating',
            section: 'format correction',
          })
          correctionResult = streamText({
            model: nineRouter(routerModelId),
            system: profile.buildCorrectionSystemPrompt(validation.issues),
            messages: [
              ...aiMessages,
              {
                role: 'user',
                content:
                  '<invalid-artifact>\n' +
                  fullText +
                  '\n</invalid-artifact>\nReturn a corrected artifact only.',
              },
            ],
            abortSignal: signal,
          })
          let correctedText = ''
          const correctionReader = correctionResult.textStream.getReader()
          try {
            while (true) {
              const { done, value } = await correctionReader.read()
              if (done) break
              correctedText += value
              if (Buffer.byteLength(correctedText, 'utf8') > profile.maxBytes) {
                oversize = true
                await correctionReader.cancel()
                break
              }
            }
          } finally {
            try {
              correctionReader.releaseLock()
            } catch {}
          }
          correctionFinishReason = await readFinishReason(correctionResult)
          if (oversize || correctionFinishReason === 'length') {
            await failInvalid({
              phase: oversize ? 'oversize' : 'incomplete',
              contentLength: correctedText.length,
              finishReason: correctionFinishReason,
            })
            return
          }
          const correctedValidation = profile.validate(correctedText)
          if (!correctedValidation.valid) {
            await failInvalid({
              phase: 'validation',
              issues: correctedValidation.issues,
              contentLength: correctedText.length,
              finishReason: correctionFinishReason,
            })
            return
          }
          validatedText = correctedText
          if (protocolIssue && assistantText && !sentGenerating) {
            sendEvent({
              type: 'artifact-assistant-text-delta',
              generationId: genId,
              modelId,
              kind: profile.kind,
              operation,
              text: assistantText,
            })
          }
        } else if (!validation.valid) {
          await failInvalid({
            phase: 'validation',
            issues: validation.issues,
            contentLength: fullText.length,
            finishReason,
          })
          return
        }

        const built = profile.buildArtifact(
          validatedText,
          userContent,
          assistantText,
        )
        if (!built) {
          await failInvalid({
            phase: 'validation',
            contentLength: fullText.length,
            finishReason,
          })
          return
        }

        let usageData: UsageLike | null = null
        try {
          usageData = (await result.usage) as UsageLike
        } catch {}
        if (correctionResult) {
          try {
            const correctionUsage = (await correctionResult.usage) as UsageLike
            const inputTokens =
              (usageData?.inputTokens ?? usageData?.promptTokens ?? 0) +
              (correctionUsage?.inputTokens ??
                correctionUsage?.promptTokens ??
                0)
            const outputTokens =
              (usageData?.outputTokens ?? usageData?.completionTokens ?? 0) +
              (correctionUsage?.outputTokens ??
                correctionUsage?.completionTokens ??
                0)
            usageData = {
              inputTokens,
              outputTokens,
              totalTokens:
                (usageData?.totalTokens ?? inputTokens + outputTokens) +
                (correctionUsage?.totalTokens ?? 0),
            }
          } catch {}
        }

        const latencyMs = Date.now() - startTime
        const ttft = firstTokenAt ? firstTokenAt - startTime : null

        logArtifactLifecycle({
          generationId: genId,
          conversationId: convId,
          messageId: assistantMsgId,
          operation,
          kind: profile.kind,
          phase: 'saving',
          status: 'streaming',
          byteSize: built.fileSize,
          latencyMs,
          timeToFirstTokenMs: ttft,
          inputTokens: usageData?.inputTokens ?? usageData?.promptTokens,
          outputTokens: usageData?.outputTokens ?? usageData?.completionTokens,
          totalTokens: usageData?.totalTokens,
        })
        sendEvent({
          type: 'artifact-status',
          generationId: genId,
          modelId,
          kind: profile.kind,
          operation,
          phase: 'saving',
        })

        const finalizeStart = Date.now()
        let descriptor: Awaited<ReturnType<typeof finalizeArtifactVersion>>
        try {
          const baseFinalize = {
            userId,
            conversationId: convId,
            messageId: assistantMsgId,
            generationId: genId,
            kind: profile.kind,
            title: built.title,
            modelId,
            routerModelId,
            fileName: built.fileName,
            mimeType: profile.mimeType,
            bytes: Buffer.from(built.markdown, 'utf-8'),
            ...(built.designMeta ? { designMeta: built.designMeta } : {}),
            summary: built.summary,
            usage: usageData,
            timing: { latencyMs, timeToFirstTokenMs: ttft },
          } as const
          descriptor =
            operation === 'revise'
              ? await finalizeArtifactVersion({
                  ...baseFinalize,
                  finalizationMode: 'revise',
                  artifactId: input.artifactId as string,
                  sourceArtifactId: input.sourceArtifactId as string,
                  sourceVersionId: input.sourceVersionId as string,
                  expectedCurrentVersionId:
                    input.expectedCurrentVersionId as string,
                })
              : operation === 'fork'
                ? await finalizeArtifactVersion({
                    ...baseFinalize,
                    finalizationMode: 'fork',
                    sourceArtifactId: input.sourceArtifactId as string,
                    sourceVersionId: input.sourceVersionId as string,
                    expectedCurrentVersionId:
                      input.expectedCurrentVersionId as string,
                  })
                : await finalizeArtifactVersion({
                    ...baseFinalize,
                    finalizationMode: 'create',
                  })
        } catch {
          logServerFailure('artifact.finalization_failed')
          const wonFinalize = await finalizeTerminalRun({
            genId,
            status: 'failed',
            error: { message: profile.failureMessage, code: 'ERR-010' },
          })
          if (wonFinalize) {
            await refundCredits({
              userId,
              generationRunId: genId,
              modelId,
              amount: cost,
            })
          }
          logArtifactLifecycle({
            generationId: genId,
            conversationId: convId,
            messageId: assistantMsgId,
            operation,
            kind: profile.kind,
            phase: 'terminal',
            status: 'failed',
            code: 'ERR-010',
            latencyMs: Date.now() - startTime,
            finalizationDurationMs: Date.now() - finalizeStart,
          })
          sendEvent({
            type: 'artifact-status',
            generationId: genId,
            modelId,
            kind: profile.kind,
            operation,
            phase: 'failed',
            message: profile.failureMessage,
          })
          sendEvent({
            type: 'artifact-error',
            generationId: genId,
            modelId,
            kind: profile.kind,
            operation,
            code: 'ERR-010',
            retryable: true,
            message: profile.failureMessage,
          })
          sendEvent({
            type: 'artifact-done',
            generationId: genId,
            modelId,
            kind: profile.kind,
            operation,
            status: 'failed',
            messageId: assistantMsgId,
            conversationId: convId,
          })
          controller.close()
          return
        }
        const finalizationDurationMs = Date.now() - finalizeStart

        sendEvent({
          type: 'artifact-created',
          generationId: genId,
          modelId,
          kind: profile.kind,
          operation,
          artifactId: descriptor.artifactId,
          versionId: descriptor.versionId,
          title: descriptor.title,
          version: descriptor.version,
          messageId: assistantMsgId,
          conversationId: convId,
          routerModelId,
          summary: built.summary,
          artifact: {
            attachmentId: descriptor.attachmentId,
            fileName: descriptor.fileName,
            fileSize: descriptor.fileSize,
            mimeType: descriptor.mimeType,
          },
          ...(descriptor.designMeta
            ? { designMeta: descriptor.designMeta }
            : {}),
        })

        logArtifactLifecycle({
          generationId: genId,
          conversationId: convId,
          messageId: assistantMsgId,
          artifactId: descriptor.artifactId,
          versionId: descriptor.versionId,
          operation,
          kind: profile.kind,
          phase: 'terminal',
          status: 'completed',
          byteSize: descriptor.fileSize,
          version: descriptor.version,
          latencyMs: Date.now() - startTime,
          timeToFirstTokenMs: ttft,
          finalizationDurationMs,
          inputTokens: usageData?.inputTokens ?? usageData?.promptTokens,
          outputTokens: usageData?.outputTokens ?? usageData?.completionTokens,
          totalTokens: usageData?.totalTokens,
          fanOut: input.fanOut,
          revisionCount: input.revisionCount,
        })

        sendEvent({
          type: 'artifact-status',
          generationId: genId,
          modelId,
          kind: profile.kind,
          operation,
          phase: 'completed',
        })

        sendEvent({
          type: 'artifact-done',
          generationId: genId,
          modelId,
          kind: profile.kind,
          operation,
          status: 'completed',
          messageId: assistantMsgId,
          conversationId: convId,
        })
      } catch (err) {
        if (err instanceof ArtifactGenerationProtocolError) {
          await failInvalid({
            phase:
              err.code === 'artifact-oversized' ? 'oversize' : 'validation',
            issues: [err.code],
            contentLength: fullText.length,
          })
          return
        }
        const isAbort =
          (err instanceof Error && err.name === 'AbortError') || signal.aborted
        if (!isAbort) {
          logServerFailure('inference.artifact_failed', profile.kind)
        }
        try {
          if (isAbort) {
            await refundOnce({
              userId,
              genId,
              modelId,
              amount: cost,
              status: 'cancelled',
            })
          } else {
            const won = await finalizeTerminalRun({
              genId,
              status: 'failed',
              error: { message: profile.failureMessage, code: 'ERR-016' },
            })
            if (won) {
              await refundCredits({
                userId,
                generationRunId: genId,
                modelId,
                amount: cost,
              })
            }
          }
        } catch {
          logServerFailure('inference.artifact_settlement_failed')
        }

        logArtifactLifecycle({
          generationId: genId,
          conversationId: convId,
          messageId: assistantMsgId,
          operation,
          kind: profile.kind,
          phase: 'terminal',
          status: isAbort ? 'cancelled' : 'failed',
          code: isAbort ? undefined : 'ERR-016',
          latencyMs: Date.now() - startTime,
        })

        if (isAbort) {
          sendEvent({
            type: 'artifact-status',
            generationId: genId,
            modelId,
            kind: profile.kind,
            operation,
            phase: 'cancelled',
            message: profile.cancelledMessage,
          })
          sendEvent({
            type: 'artifact-done',
            generationId: genId,
            modelId,
            kind: profile.kind,
            operation,
            status: 'cancelled',
            messageId: assistantMsgId,
            conversationId: convId,
          })
        } else {
          sendEvent({
            type: 'artifact-status',
            generationId: genId,
            modelId,
            kind: profile.kind,
            operation,
            phase: 'failed',
            message: profile.incompleteMessage,
          })
          sendEvent({
            type: 'artifact-error',
            generationId: genId,
            modelId,
            kind: profile.kind,
            operation,
            code: 'ERR-016',
            retryable: true,
            message: profile.incompleteMessage,
          })
          sendEvent({
            type: 'artifact-done',
            generationId: genId,
            modelId,
            kind: profile.kind,
            operation,
            status: 'failed',
            messageId: assistantMsgId,
            conversationId: convId,
          })
        }
      } finally {
        controllers.delete(genId)
        input.onSettled?.()
        try {
          controller.close()
        } catch {}
      }
    },
  })

  const firstProfile = profile
  return new Response(sseStream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Generation-Id': genId,
      'X-Conversation-Id': convId,
      'X-Router-Model-Id': routerModelId,
      'X-Artifact-Kind': firstProfile.kind,
      ...(routingReason ? { 'X-Routing-Reason': routingReason } : {}),
    },
  })
}

export type GenerateArtifactsInput = {
  conversationId?: string
  modelId: string
  content: string
  operation: ArtifactOperation
  attachmentIds?: string[]
  enableWebSearch?: boolean
}

export async function multiplexArtifactResponses(
  responses: Response[],
  fallbackConvId: string,
): Promise<Response> {
  const encoder = new TextEncoder()
  const activeReaders = new Set<ReadableStreamDefaultReader<Uint8Array>>()
  const merged = new ReadableStream({
    async start(controller) {
      const forward = async (res: Response) => {
        const reader = res.body?.getReader()
        if (!reader) return
        activeReaders.add(reader)
        const decoder = new TextDecoder()
        let buffer = ''
        const flushFrame = (frame: string) => {
          const line = frame.split('\n').find((l) => l.startsWith('data:'))
          if (!line) return
          const payload = line.slice(5).trim()
          if (!payload || payload === '[DONE]') return
          try {
            const event = parseArtifactStreamEvent(JSON.parse(payload))
            controller.enqueue(encoder.encode(encodeArtifactSseEvent(event)))
          } catch {}
        }
        try {
          while (true) {
            const { done, value } = await reader.read()
            if (done) break
            buffer += decoder.decode(value, { stream: true })
            const parts = buffer.split('\n\n')
            buffer = parts.pop() ?? ''
            for (const part of parts) flushFrame(part)
          }
          buffer += decoder.decode()
          if (buffer.trim()) flushFrame(buffer)
        } finally {
          activeReaders.delete(reader)
          try {
            reader.releaseLock()
          } catch {}
        }
      }
      try {
        await Promise.all(responses.map(forward))
        controller.close()
      } catch (err) {
        controller.error(err)
      }
    },
    async cancel(reason) {
      for (const r of activeReaders) {
        try {
          await r.cancel(reason)
        } catch {}
      }
      activeReaders.clear()
    },
  })
  const firstGenId =
    responses[0]?.headers.get('X-Generation-Id') ?? crypto.randomUUID()
  const firstKind = responses[0]?.headers.get('X-Artifact-Kind') ?? 'prd'
  const firstRouter = responses[0]?.headers.get('X-Router-Model-Id') ?? ''
  const firstReason = responses[0]?.headers.get('X-Routing-Reason')
  return new Response(merged, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Generation-Id': firstGenId,
      'X-Conversation-Id': fallbackConvId,
      ...(firstRouter ? { 'X-Router-Model-Id': firstRouter } : {}),
      'X-Artifact-Kind': firstKind,
      ...(firstReason ? { 'X-Routing-Reason': firstReason } : {}),
    },
  })
}

const MAX_CLARIFICATION_BYTES = 16 * 1024

async function executeDesignScopeClarification(input: {
  signal?: AbortSignal
  userId: string
  conversationId: string
  modelId: string
  routerModelId: string
  routingReason?: string
  cost: number
  userContent: string
  resolvedMentions: ResolvedArtifactMention[]
  sourceArtifactId: string
  sourceVersionId: string
  systemPrompt: string
}): Promise<Response> {
  const {
    userId,
    conversationId,
    modelId,
    routerModelId,
    routingReason,
    cost,
    userContent,
    resolvedMentions,
    sourceArtifactId,
    sourceVersionId,
    systemPrompt,
  } = input
  const genId = crypto.randomUUID()
  const startTime = Date.now()

  const preflight = await db.transaction(async (tx) => {
    await assertConversationMessageLimit({
      tx,
      conversationId,
      userId,
    })
    await tx
      .update(conversations)
      .set({ updatedAt: new Date() })
      .where(
        and(
          eq(conversations.id, conversationId),
          eq(conversations.userId, userId),
        ),
      )

    const [userMsg] = await tx
      .insert(messages)
      .values({
        conversationId,
        role: 'user',
        content: userContent,
      })
      .returning()

    if (resolvedMentions.length > 0) {
      await persistArtifactMentions(tx, {
        messageId: userMsg.id,
        conversationId,
        mentions: resolvedMentions,
      })
    }

    const [assistantMsg] = await tx
      .insert(messages)
      .values({
        conversationId,
        role: 'assistant',
        content: '',
      })
      .returning()

    await tx.insert(generationRuns).values({
      id: genId,
      messageId: assistantMsg.id,
      requestMessageId: userMsg.id,
      conversationId,
      modelId,
      routerModelId,
      skillId: 'none',
      status: 'streaming',
      startedAt: new Date(),
      sourceArtifactId: null,
      sourceVersionId: null,
      designFrameId: null,
    })

    input.signal?.throwIfAborted()
    await reserveGenerationBatchCredits(tx, {
      userId,
      reservations: [{ generationRunId: genId, modelId, amount: cost }],
    })

    return { assistantMsgId: assistantMsg.id }
  })

  const [existingConv] = await db
    .select({ title: conversations.title })
    .from(conversations)
    .where(eq(conversations.id, conversationId))
  if (!existingConv?.title || existingConv.title === 'New Chat') {
    void autoTitleConversation(conversationId, userContent)
  }

  let aiMessages: ModelMessage[]
  try {
    aiMessages = (await buildModelHistory(conversationId)).filter(
      (m) => !(m.role === 'assistant' && m.content === ''),
    )
  } catch (err) {
    await refundOnce({
      userId,
      genId,
      modelId,
      amount: cost,
      status: 'failed',
    }).catch(() => {})
    throw err
  }

  const abortController = new AbortController()
  const signal = input.signal
    ? AbortSignal.any([input.signal, abortController.signal])
    : abortController.signal
  controllers.set(genId, abortController)
  const encoder = new TextEncoder()

  const sseStream = new ReadableStream({
    async start(controller) {
      const sendEvent = (event: ArtifactStreamEvent) => {
        try {
          const parsed = parseArtifactStreamEvent({
            ...event,
            sourceArtifactId,
            sourceVersionId,
            clarification: true,
          })
          controller.enqueue(encoder.encode(encodeArtifactSseEvent(parsed)))
        } catch {}
      }

      const failClarification = async (message: string, code = 'ERR-001') => {
        const won = await finalizeTerminalRun({
          genId,
          status: 'failed',
          error: { message, code },
        })
        if (won) {
          await refundCredits({
            userId,
            generationRunId: genId,
            modelId,
            amount: cost,
          })
        }
        sendEvent({
          type: 'artifact-error',
          generationId: genId,
          modelId,
          kind: 'design-canvas',
          operation: 'revise',
          code,
          retryable: true,
          message,
        })
        sendEvent({
          type: 'artifact-done',
          generationId: genId,
          modelId,
          kind: 'design-canvas',
          operation: 'revise',
          status: 'failed',
          messageId: preflight.assistantMsgId,
          conversationId,
        })
      }

      let firstTokenAt: number | null = null
      let fullText = ''
      let oversize = false
      try {
        signal.throwIfAborted()
        const result = streamText({
          model: nineRouter(routerModelId),
          system: systemPrompt,
          messages: aiMessages,
          abortSignal: signal,
          onChunk: () => {
            if (firstTokenAt === null) firstTokenAt = Date.now()
          },
        })

        const reader = result.textStream.getReader()
        try {
          while (true) {
            const { done, value } = await reader.read()
            if (done) break
            if (firstTokenAt === null) firstTokenAt = Date.now()
            if (!value) continue
            if (
              Buffer.byteLength(fullText + value, 'utf8') >
              MAX_CLARIFICATION_BYTES
            ) {
              oversize = true
              await reader.cancel()
              break
            }
            fullText += value
            sendEvent({
              type: 'artifact-assistant-text-delta',
              generationId: genId,
              modelId,
              kind: 'design-canvas',
              operation: 'revise',
              text: value,
            })
          }
        } finally {
          try {
            reader.releaseLock()
          } catch {}
        }

        if (signal.aborted && !oversize) {
          await refundOnce({
            userId,
            genId,
            modelId,
            amount: cost,
            status: 'cancelled',
          })
          sendEvent({
            type: 'artifact-status',
            generationId: genId,
            modelId,
            kind: 'design-canvas',
            operation: 'revise',
            phase: 'cancelled',
            message: 'Permintaan dibatalkan.',
          })
          sendEvent({
            type: 'artifact-done',
            generationId: genId,
            modelId,
            kind: 'design-canvas',
            operation: 'revise',
            status: 'cancelled',
            messageId: preflight.assistantMsgId,
            conversationId,
          })
          return
        }

        const finishReason = await readFinishReason(result)
        if (oversize || finishReason === 'length' || !fullText.trim()) {
          await failClarification(
            'Model tidak menghasilkan pertanyaan klarifikasi yang lengkap.',
          )
          return
        }

        let usageData: UsageLike | null = null
        try {
          usageData = (await result.usage) as UsageLike
        } catch {}
        const latencyMs = Date.now() - startTime
        const ttft = firstTokenAt ? firstTokenAt - startTime : null
        const inputTokens =
          usageData?.inputTokens ?? usageData?.promptTokens ?? null
        const outputTokens =
          usageData?.outputTokens ?? usageData?.completionTokens ?? null
        const totalTokens = usageData?.totalTokens ?? null

        await db.transaction(async (tx) => {
          const updated = await tx
            .update(generationRuns)
            .set({
              status: 'completed',
              content: fullText,
              promptTokens: inputTokens,
              completionTokens: outputTokens,
              totalTokens,
              latencyMs,
              timeToFirstTokenMs: ttft,
              completedAt: new Date(),
            })
            .where(
              and(
                eq(generationRuns.id, genId),
                eq(generationRuns.status, 'streaming'),
              ),
            )
            .returning({ id: generationRuns.id })
          if (updated.length === 0) return
          await tx
            .update(messages)
            .set({ content: fullText })
            .where(eq(messages.id, preflight.assistantMsgId))
          if (usageData) {
            await tx.insert(usageRecords).values({
              userId,
              generationRunId: genId,
              modelId,
              promptTokens: inputTokens ?? 0,
              completionTokens: outputTokens ?? 0,
              totalTokens: totalTokens ?? 0,
            })
          }
        })

        sendEvent({
          type: 'artifact-done',
          generationId: genId,
          modelId,
          kind: 'design-canvas',
          operation: 'revise',
          status: 'completed',
          messageId: preflight.assistantMsgId,
          conversationId,
        })
      } catch (err) {
        const isAbort =
          (err instanceof Error && err.name === 'AbortError') || signal.aborted
        if (isAbort) {
          await refundOnce({
            userId,
            genId,
            modelId,
            amount: cost,
            status: 'cancelled',
          }).catch(() => {})
          sendEvent({
            type: 'artifact-status',
            generationId: genId,
            modelId,
            kind: 'design-canvas',
            operation: 'revise',
            phase: 'cancelled',
            message: 'Permintaan dibatalkan.',
          })
          sendEvent({
            type: 'artifact-done',
            generationId: genId,
            modelId,
            kind: 'design-canvas',
            operation: 'revise',
            status: 'cancelled',
            messageId: preflight.assistantMsgId,
            conversationId,
          })
        } else {
          await failClarification(
            'Gagal meminta klarifikasi dari model.',
          ).catch(() => {})
        }
      } finally {
        controllers.delete(genId)
        try {
          controller.close()
        } catch {}
      }
    },
  })

  return new Response(sseStream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Generation-Id': genId,
      'X-Conversation-Id': conversationId,
      'X-Router-Model-Id': routerModelId,
      'X-Clarification': '1',
      ...(routingReason ? { 'X-Routing-Reason': routingReason } : {}),
    },
  })
}

export async function generateArtifactsCore({
  data,
  request,
}: {
  data: GenerateArtifactsInput
  request: Request
}): Promise<Response> {
  const session = await getAuthSession(request)
  checkUserNotBanned(session.user)
  const userId = session.user.id
  await assertArtifactConversation(data.conversationId, userId)

  const planned = await planArtifactOperations({
    userId,
    operation: data.operation,
    content: data.content,
  })
  return withInferenceCapacity(request, planned.length, (signal) =>
    generateArtifactsWithinCapacity(data, userId, planned, signal),
  )
}

async function assertArtifactConversation(
  conversationId: string | undefined,
  userId: string,
) {
  if (!conversationId) return
  const [conversation] = await db
    .select({ id: conversations.id })
    .from(conversations)
    .where(
      and(
        eq(conversations.id, conversationId),
        eq(conversations.userId, userId),
      ),
    )
  if (!conversation) throw new AppError('Forbidden', 403, 'ERR-003')
}

async function generateArtifactsWithinCapacity(
  data: GenerateArtifactsInput,
  userId: string,
  planned: Awaited<ReturnType<typeof planArtifactOperations>>,
  signal: AbortSignal,
) {
  const mentionInputs = extractMentions(data.operation)
  let resolvedMentions: ResolvedArtifactMention[] = []
  if (mentionInputs.length > 0) {
    if (!data.conversationId) {
      throw new AppError(
        'Conversation required for artifact mentions',
        400,
        'ERR-003',
      )
    }
    resolvedMentions = await resolveArtifactMentions({
      userId,
      conversationId: data.conversationId,
      mentions: mentionInputs,
    })
  }

  const distinctProfiles = new Map<string, ArtifactProfile>()
  for (const target of planned) {
    distinctProfiles.set(target.profile.rateLimitKey, target.profile)
  }
  for (const profile of distinctProfiles.values()) {
    enforceRateLimit({
      key: `${profile.rateLimitKey}:${userId}`,
      limit: profile.rateLimitPerMinute,
      windowMs: RATE_LIMIT_WINDOW_MS,
    })
  }

  const { credits: currentCredits, planId } =
    await getAccountPlanAndCredits(userId)

  const resolvedModel = await resolveInferenceModel({
    modelId: data.modelId,
    prompt: data.content,
    credits: currentCredits,
    planId,
  })
  const routerModelId = resolvedModel.routerModelId
  const cost = resolvedModel.cost
  const routingReason = resolvedModel.reason

  if (data.conversationId) {
    await checkConversationMessageLimit({
      conversationId: data.conversationId,
      userId,
      planId,
    })
  }

  const revisionCount = planned.filter((p) => p.type === 'revise').length
  const fanOut = planned.length

  type LoadedSource = {
    artifactId: string
    versionId: string
    expectedCurrentVersionId: string
    sourceMarkdown: string
    kind: ArtifactKind
    profile: ArtifactProfile
  }
  let clarificationSource: {
    artifactId: string
    versionId: string
    systemPrompt: string
  } | null = null
  const loadedSources: LoadedSource[] = []
  if (revisionCount > 0) {
    if (!data.conversationId) {
      throw new AppError('Conversation required for revision', 400, 'ERR-003')
    }
    const [conv] = await db
      .select()
      .from(conversations)
      .where(eq(conversations.id, data.conversationId))
    if (!conv || conv.userId !== userId) {
      throw new AppError('Forbidden', 403, 'ERR-003')
    }
    for (const target of planned) {
      if (target.type !== 'revise') continue
      const owned = await getOwnedArtifactVersion({
        userId,
        artifactId: target.artifactId,
        versionId: target.versionId,
      })
      if (owned.conversationId !== data.conversationId) {
        throw new AppError('Forbidden', 403, 'ERR-003')
      }
      const detail = await getOwnedArtifact({
        userId,
        artifactId: target.artifactId,
      })
      if (detail.currentVersionId !== target.versionId) {
        throw new AppError(
          'Artifact changed during generation. Review the latest version and retry.',
          409,
          'ERR-003',
        )
      }
      const { bytes } = await readArtifactVersionContentCore({
        userId,
        artifactId: target.artifactId,
        versionId: target.versionId,
      })
      const sourceMarkdown = Buffer.from(bytes).toString('utf8')
      let revisionProfile = target.profile
      if (owned.kind === 'design-canvas') {
        const prepared = prepareDesignRevision({
          sourceMarkdown,
          instruction: data.content,
          frameId: target.frameId,
          artifactId: target.artifactId,
          versionId: target.versionId,
          layoutState: detail.layoutState,
        })
        if (prepared.kind === 'clarification') {
          if (planned.length > 1) {
            throw new AppError(prepared.message, 400, 'ERR-003')
          }
          clarificationSource = {
            artifactId: target.artifactId,
            versionId: target.versionId,
            systemPrompt: prepared.systemPrompt,
          }
          continue
        }
        revisionProfile = prepared.profile
      }
      loadedSources.push({
        artifactId: target.artifactId,
        versionId: target.versionId,
        expectedCurrentVersionId: detail.currentVersionId,
        sourceMarkdown,
        kind: owned.kind,
        profile: revisionProfile,
      })
    }
  }

  let createRagSuffix = ''
  const createFileParts: Array<{
    type: 'file'
    data: string
    mediaType: string
  }> = []
  const needsCreateContext = planned.some((p) => p.type === 'create')
  if (needsCreateContext && data.conversationId) {
    try {
      const ragContext = await retrieveContext({
        conversationId: data.conversationId,
        query: data.content,
      })
      if (ragContext.length) {
        const joined = ragContext.map((c, i) => `[${i + 1}] ${c}`).join('\n\n')
        const truncated = joined.length > 4000 ? joined.slice(0, 4000) : joined
        createRagSuffix = `\n\nContext from documents:\n${truncated}`
      }
    } catch {
      logServerFailure('document.retrieval_failed')
    }
  }

  let createAttachmentIds: string[] | undefined
  if (needsCreateContext && data.attachmentIds?.length) {
    const convForAttach = data.conversationId
    if (!convForAttach) {
      throw new AppError(
        'Conversation required for attachments',
        400,
        'ERR-003',
      )
    }
    const atts = await db
      .select()
      .from(attachments)
      .where(
        and(
          inArray(attachments.id, data.attachmentIds),
          eq(attachments.userId, userId),
        ),
      )
    if (atts.length !== data.attachmentIds.length) {
      throw new AppError('Forbidden', 403, 'ERR-003')
    }
    for (const a of atts) {
      if (a.conversationId !== convForAttach) {
        throw new AppError('Attachment not in conversation', 400, 'ERR-003')
      }
    }
    const hasImage = atts.some((a) => a.mimeType.startsWith('image/'))
    if (hasImage) await requireVisionCapable(routerModelId)
    const { getObject } = await import('../../lib/r2/client')
    for (const a of atts.filter((x) => x.mimeType.startsWith('image/'))) {
      const { body } = await getObject({ bucket: a.r2Bucket, key: a.r2Key })
      createFileParts.push({
        type: 'file',
        data: (body as Buffer).toString('base64'),
        mediaType: a.mimeType,
      })
    }
    createAttachmentIds = data.attachmentIds
  }

  const totalCost = cost * planned.length
  if (currentCredits < totalCost) {
    throwZonaError('ERR-019')
  }

  if (clarificationSource && data.conversationId) {
    return executeDesignScopeClarification({
      signal,
      userId,
      conversationId: data.conversationId,
      modelId: data.modelId,
      routerModelId,
      routingReason,
      cost,
      userContent: data.content,
      resolvedMentions,
      sourceArtifactId: clarificationSource.artifactId,
      sourceVersionId: clarificationSource.versionId,
      systemPrompt: clarificationSource.systemPrompt,
    })
  }

  type PreflightRow = {
    assistantMsgId: string
    genId: string
    targetIndex: number
  }
  const preflight = await db.transaction(async (tx) => {
    let convId = data.conversationId
    let createdNew = false
    if (convId) {
      await assertConversationMessageLimit({
        tx,
        conversationId: convId,
        userId,
      })
      await tx
        .update(conversations)
        .set({ updatedAt: new Date() })
        .where(
          and(eq(conversations.id, convId), eq(conversations.userId, userId)),
        )
    } else {
      const inserted = await tx
        .insert(conversations)
        .values({ userId, title: 'New Chat', mode: 'normal' })
        .returning()
      convId = inserted[0].id
      createdNew = true
    }
    const resolvedConvId = convId as string

    const [userMsg] = await tx
      .insert(messages)
      .values({
        conversationId: resolvedConvId,
        role: 'user',
        content: data.content,
      })
      .returning()

    if (resolvedMentions.length > 0) {
      await persistArtifactMentions(tx, {
        messageId: userMsg.id,
        conversationId: resolvedConvId,
        mentions: resolvedMentions,
      })
    }

    if (createAttachmentIds?.length) {
      for (const id of createAttachmentIds) {
        await tx
          .update(attachments)
          .set({ messageId: userMsg.id })
          .where(eq(attachments.id, id))
      }
    }

    const rows: PreflightRow[] = []
    const reservations: Array<{
      generationRunId: string
      modelId: string
      amount: number
    }> = []
    const [assistantMsg] = await tx
      .insert(messages)
      .values({
        conversationId: resolvedConvId,
        role: 'assistant',
        content: '',
      })
      .returning()

    for (let i = 0; i < planned.length; i++) {
      const target = planned[i]
      const genId = crypto.randomUUID()
      const isRevise = target.type === 'revise'
      const source = isRevise
        ? loadedSources.find(
            (s) =>
              s.artifactId === (target as { artifactId: string }).artifactId,
          )
        : undefined
      await tx.insert(generationRuns).values({
        id: genId,
        messageId: assistantMsg.id,
        requestMessageId: userMsg.id,
        conversationId: resolvedConvId,
        modelId: data.modelId,
        routerModelId,
        skillId: target.profile.skillId,
        status: 'streaming',
        startedAt: new Date(),
        sourceArtifactId: source?.artifactId ?? null,
        sourceVersionId: source?.versionId ?? null,
        designFrameId:
          target.type === 'revise' ? (target.frameId ?? null) : null,
      })
      reservations.push({
        generationRunId: genId,
        modelId: data.modelId,
        amount: cost,
      })
      rows.push({ assistantMsgId: assistantMsg.id, genId, targetIndex: i })
    }

    signal.throwIfAborted()
    await reserveGenerationBatchCredits(tx, { userId, reservations })

    return {
      convId: resolvedConvId,
      userMsgId: userMsg.id,
      rows,
      createdNew,
    }
  })

  const shouldAutoTitle = !data.conversationId || preflight.createdNew
  if (shouldAutoTitle) {
    const firstKind =
      planned[0].type === 'create'
        ? artifactKindForSkill(
            (data.operation as { skillId: string }).skillId ?? 'none',
          )
        : planned[0].kind
    void firstKind
    void autoTitleConversation(preflight.convId, data.content)
  } else {
    const [existing] = await db
      .select()
      .from(conversations)
      .where(eq(conversations.id, preflight.convId))
    if (!existing?.title || existing.title === 'New Chat') {
      void autoTitleConversation(preflight.convId, data.content)
    }
  }

  try {
    const mentionSources =
      resolvedMentions.length > 0
        ? await loadArtifactMentionSources(resolvedMentions)
        : []
    const workerInputs: ArtifactWorkerInput[] = []
    for (const row of preflight.rows) {
      const target = planned[row.targetIndex]
      const aiMessages: ModelMessage[] = (
        await buildModelHistory(preflight.convId)
      ).filter((m) => !(m.role === 'assistant' && m.content === ''))
      if (mentionSources.length > 0) {
        const mentionContextMsg = buildMentionContext(mentionSources)
        const lastUserIdx = aiMessages.findLastIndex((m) => m.role === 'user')
        if (lastUserIdx >= 0) {
          aiMessages.splice(lastUserIdx, 0, mentionContextMsg)
        } else {
          aiMessages.push(mentionContextMsg)
        }
      }
      let systemPrompt: string
      let workerProfile = target.profile
      let sourceIds: Pick<
        ArtifactWorkerInput,
        | 'artifactId'
        | 'sourceArtifactId'
        | 'sourceVersionId'
        | 'expectedCurrentVersionId'
      > = {}
      if (target.type === 'revise') {
        const source = loadedSources.find(
          (s) => s.artifactId === target.artifactId,
        )
        if (!source) throw new AppError('Source not loaded', 500, 'ERR-013')
        workerProfile = source.profile
        systemPrompt = workerProfile.buildRevisionSystemPrompt({
          instruction: data.content,
          sourceMarkdown: source.sourceMarkdown,
          ragSuffix: '',
        })
        sourceIds = {
          artifactId: source.artifactId,
          sourceArtifactId: source.artifactId,
          sourceVersionId: source.versionId,
          expectedCurrentVersionId: source.expectedCurrentVersionId,
        }
      } else {
        systemPrompt = target.profile.buildSystemPrompt({
          userContent: data.content,
          ragSuffix: createRagSuffix,
        })
        if (createFileParts.length) {
          for (let i = aiMessages.length - 1; i >= 0; i--) {
            if (aiMessages[i].role === 'user') {
              const current = aiMessages[i]
              if (typeof current.content === 'string') {
                current.content = [
                  { type: 'text', text: data.content },
                  ...createFileParts,
                ] as ModelMessage['content']
              }
              break
            }
          }
        }
      }
      workerInputs.push({
        profile: workerProfile,
        operation: target.type,
        userId,
        convId: preflight.convId,
        assistantMsgId: row.assistantMsgId,
        genId: row.genId,
        modelId: data.modelId,
        routerModelId,
        routingReason,
        cost,
        userContent: data.content,
        aiMessages,
        systemPrompt,
        startTime: Date.now(),
        fanOut,
        revisionCount,
        contextCount: 0,
        mentionCount: 0,
        ...sourceIds,
      })
    }

    const responses = await Promise.all(
      workerInputs.map((worker) =>
        executeArtifactGeneration({ ...worker, signal }),
      ),
    )
    return multiplexArtifactResponses(responses, preflight.convId)
  } catch (workerSetupError) {
    for (const row of preflight.rows) {
      try {
        await db
          .update(generationRuns)
          .set({ status: 'failed', completedAt: new Date() })
          .where(eq(generationRuns.id, row.genId))
        await refundCredits({
          userId,
          generationRunId: row.genId,
          modelId: data.modelId,
          amount: cost,
        })
      } catch {
        logServerFailure('inference.artifact_settlement_failed')
      }
    }
    throw workerSetupError
  }
}

export type CompareTerminalStatus =
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'partial_failure'
  | 'running'

export function deriveCompareTerminalStatus(
  statuses: string[],
): CompareTerminalStatus {
  if (statuses.length === 0) return 'running'
  if (statuses.every((s) => s === 'completed')) return 'completed'
  if (statuses.every((s) => s === 'failed')) return 'failed'
  if (statuses.every((s) => s === 'cancelled')) return 'cancelled'
  if (statuses.some((s) => s === 'streaming')) return 'running'
  return 'partial_failure'
}

async function waitForOneGenerationTerminal(
  genId: string,
  timeoutMs = env.GENERATION_TIMEOUT_MS + 10_000,
): Promise<string> {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    const [row] = await db
      .select({ status: generationRuns.status })
      .from(generationRuns)
      .where(eq(generationRuns.id, genId))
    if (row && row.status !== 'streaming') return row.status
    await new Promise((r) => setTimeout(r, 100))
  }
  throw new Error(`Generation ${genId} did not reach terminal in time`)
}

async function settleCompareArtifactRuns(args: {
  comparisonRunIds: string[]
  generationIds: string[]
}): Promise<void> {
  await Promise.allSettled(
    args.generationIds.map((genId) => waitForOneGenerationTerminal(genId)),
  )
  for (const runId of args.comparisonRunIds) {
    try {
      const gens = await db
        .select({ status: generationRuns.status })
        .from(generationRuns)
        .where(eq(generationRuns.comparisonRunId, runId))
      const terminal = gens.filter((g) => g.status !== 'streaming')
      if (terminal.length !== gens.length || gens.length === 0) continue
      const status = deriveCompareTerminalStatus(gens.map((g) => g.status))
      if (status === 'running') continue
      await db
        .update(comparisonRuns)
        .set({ status, completedAt: new Date() })
        .where(eq(comparisonRuns.id, runId))
    } catch {
      logServerFailure('inference.comparison_barrier_failed')
    }
  }
}

export async function multiplexCompareArtifactResponses(
  responses: Response[],
  opts: {
    conversationId: string
    comparisonRunIds: string[]
    artifactKind: string
  },
): Promise<Response> {
  const merged = await multiplexArtifactResponses(
    responses,
    opts.conversationId,
  )
  const headers = new Headers(merged.headers)
  headers.delete('X-Generation-Id')
  headers.delete('X-Router-Model-Id')
  headers.delete('X-Routing-Reason')
  headers.set('X-Conversation-Id', opts.conversationId)
  headers.set('X-Comparison-Run-Ids', opts.comparisonRunIds.join(','))
  headers.set('X-Artifact-Kind', opts.artifactKind)
  return new Response(merged.body, { headers })
}

export async function generateCompareArtifactsCore({
  data,
  request,
}: {
  data: CompareArtifactInput
  request: Request
}): Promise<Response> {
  const session = await getAuthSession(request)
  checkUserNotBanned(session.user)
  const userId = session.user.id
  await assertArtifactConversation(data.conversationId, userId)

  const comparePlan = await planCompareArtifactOperations({
    userId,
    operation: data.operation,
    modelIds: data.modelIds,
    content: data.content,
  })
  return withInferenceCapacity(request, data.modelIds.length, (signal) =>
    generateCompareArtifactsWithinCapacity(data, userId, comparePlan, signal),
  )
}

function startCompareWorkers(
  workers: ArtifactWorkerInput[],
  signal: AbortSignal,
) {
  const groups = Map.groupBy(workers, (worker) => worker.comparisonRunId)
  let turn = Promise.resolve()
  const jobs: { worker: ArtifactWorkerInput; response: Promise<Response> }[] =
    []
  for (const group of groups.values()) {
    const nextTurn = Promise.withResolvers<void>()
    let remaining = group.length
    const onSettled = () => {
      if (--remaining === 0) nextTurn.resolve()
    }
    for (const worker of group) {
      const response = executeArtifactGeneration({
        ...worker,
        signal,
        turn,
        onSettled,
      }).catch((error) => {
        onSettled()
        throw error
      })
      jobs.push({ worker, response })
    }
    turn = nextTurn.promise
  }
  return jobs
}

async function generateCompareArtifactsWithinCapacity(
  data: CompareArtifactInput,
  userId: string,
  comparePlan: Awaited<ReturnType<typeof planCompareArtifactOperations>>,
  signal: AbortSignal,
) {
  const planned = comparePlan.targets

  const mentionInputs = extractMentions(data.operation)
  let resolvedMentions: ResolvedArtifactMention[] = []
  if (mentionInputs.length > 0) {
    if (!data.conversationId) {
      throw new AppError(
        'Conversation required for artifact mentions',
        400,
        'ERR-003',
      )
    }
    resolvedMentions = await resolveArtifactMentions({
      userId,
      conversationId: data.conversationId,
      mentions: mentionInputs,
    })
  }

  const distinctProfiles = new Map<string, ArtifactProfile>()
  for (const target of planned) {
    distinctProfiles.set(target.profile.rateLimitKey, target.profile)
  }
  for (const profile of distinctProfiles.values()) {
    enforceRateLimit({
      key: `${profile.rateLimitKey}:${userId}`,
      limit: profile.rateLimitPerMinute,
      windowMs: RATE_LIMIT_WINDOW_MS,
    })
  }

  if (data.operation.type === 'create') {
    if (!skillSupportsCompare(data.operation.skillId)) {
      throw new AppError(
        'Skill ini hanya tersedia untuk mode single model.',
        400,
        'ERR-003',
      )
    }
  } else {
    for (const target of planned) {
      if (!skillSupportsCompare(target.profile.skillId)) {
        throw new AppError(
          'Skill ini hanya tersedia untuk mode single model.',
          400,
          'ERR-003',
        )
      }
    }
  }

  const { credits: currentCredits, planId } =
    await getAccountPlanAndCredits(userId)

  const modelCosts = new Map<string, { cost: number; routerModelId: string }>()
  for (const modelId of data.modelIds) {
    const resolved = await resolveInferenceModel({
      modelId,
      prompt: data.content,
      credits: currentCredits,
      planId,
    })
    modelCosts.set(modelId, {
      cost: resolved.cost,
      routerModelId: resolved.routerModelId,
    })
  }

  const totalCost = comparePlan.generations.reduce(
    (sum, g) => sum + (modelCosts.get(g.modelId)?.cost ?? 0),
    0,
  )
  if (currentCredits < totalCost) {
    throwZonaError('ERR-019')
  }

  if (data.conversationId) {
    await checkConversationMessageLimit({
      conversationId: data.conversationId,
      userId,
      planId,
    })
  }

  const revisionCount = planned.filter((p) => p.type === 'revise').length
  const fanOut = comparePlan.generations.length

  type LoadedSource = {
    artifactId: string
    versionId: string
    expectedCurrentVersionId: string
    sourceMarkdown: string
    kind: ArtifactKind
    profile: ArtifactProfile
  }
  const loadedSources: LoadedSource[] = []
  if (revisionCount > 0) {
    if (!data.conversationId) {
      throw new AppError('Conversation required for revision', 400, 'ERR-003')
    }
    const [conv] = await db
      .select()
      .from(conversations)
      .where(eq(conversations.id, data.conversationId))
    if (!conv || conv.userId !== userId) {
      throw new AppError('Forbidden', 403, 'ERR-003')
    }
    for (const target of planned) {
      if (target.type !== 'revise') continue
      const owned = await getOwnedArtifactVersion({
        userId,
        artifactId: target.artifactId,
        versionId: target.versionId,
      })
      if (owned.conversationId !== data.conversationId) {
        throw new AppError('Forbidden', 403, 'ERR-003')
      }
      const detail = await getOwnedArtifact({
        userId,
        artifactId: target.artifactId,
      })
      if (detail.currentVersionId !== target.versionId) {
        throw new AppError(
          'Artifact changed during generation. Review the latest version and retry.',
          409,
          'ERR-003',
        )
      }
      const { bytes } = await readArtifactVersionContentCore({
        userId,
        artifactId: target.artifactId,
        versionId: target.versionId,
      })
      const sourceMarkdown = Buffer.from(bytes).toString('utf8')
      loadedSources.push({
        artifactId: target.artifactId,
        versionId: target.versionId,
        expectedCurrentVersionId: detail.currentVersionId,
        sourceMarkdown,
        kind: owned.kind,
        profile:
          owned.kind === 'design-canvas'
            ? createDesignRevisionProfile({
                sourceMarkdown,
                instruction: data.content,
                frameId: target.frameId,
                artifactId: target.artifactId,
                versionId: target.versionId,
                layoutState: detail.layoutState,
              })
            : target.profile,
      })
    }
  }

  let createRagSuffix = ''
  const createFileParts: Array<{
    type: 'file'
    data: string
    mediaType: string
  }> = []
  const needsCreateContext = planned.some((p) => p.type === 'create')
  if (needsCreateContext && data.conversationId) {
    try {
      const ragContext = await retrieveContext({
        conversationId: data.conversationId,
        query: data.content,
      })
      if (ragContext.length) {
        const joined = ragContext.map((c, i) => `[${i + 1}] ${c}`).join('\n\n')
        const truncated = joined.length > 4000 ? joined.slice(0, 4000) : joined
        createRagSuffix = `\n\nContext from documents:\n${truncated}`
      }
    } catch {
      logServerFailure('document.retrieval_failed')
    }
  }

  let createAttachmentIds: string[] | undefined
  if (needsCreateContext && data.attachmentIds?.length) {
    const convForAttach = data.conversationId
    if (!convForAttach) {
      throw new AppError(
        'Conversation required for attachments',
        400,
        'ERR-003',
      )
    }
    const atts = await db
      .select()
      .from(attachments)
      .where(
        and(
          inArray(attachments.id, data.attachmentIds),
          eq(attachments.userId, userId),
        ),
      )
    if (atts.length !== data.attachmentIds.length) {
      throw new AppError('Forbidden', 403, 'ERR-003')
    }
    for (const a of atts) {
      if (a.conversationId !== convForAttach) {
        throw new AppError('Attachment not in conversation', 400, 'ERR-003')
      }
    }
    const hasImage = atts.some((a) => a.mimeType.startsWith('image/'))
    if (hasImage) {
      for (const { routerModelId } of modelCosts.values()) {
        await requireVisionCapable(routerModelId)
      }
    }
    const { getObject } = await import('../../lib/r2/client')
    for (const a of atts.filter((x) => x.mimeType.startsWith('image/'))) {
      const { body } = await getObject({ bucket: a.r2Bucket, key: a.r2Key })
      createFileParts.push({
        type: 'file',
        data: (body as Buffer).toString('base64'),
        mediaType: a.mimeType,
      })
    }
    createAttachmentIds = data.attachmentIds
  }

  type PreflightRow = {
    assistantMsgId: string
    genId: string
    targetIndex: number
    modelId: string
    comparisonRunId: string
  }
  const preflight = await db.transaction(async (tx) => {
    let convId = data.conversationId
    let createdNew = false
    if (convId) {
      await assertConversationMessageLimit({
        tx,
        conversationId: convId,
        userId,
      })
      await tx
        .update(conversations)
        .set({ mode: 'compare', updatedAt: new Date() })
        .where(
          and(eq(conversations.id, convId), eq(conversations.userId, userId)),
        )
    } else {
      const inserted = await tx
        .insert(conversations)
        .values({ userId, title: 'New Chat', mode: 'compare' })
        .returning()
      convId = inserted[0].id
      createdNew = true
    }
    const resolvedConvId = convId as string

    const [userMsg] = await tx
      .insert(messages)
      .values({
        conversationId: resolvedConvId,
        role: 'user',
        content: data.content,
      })
      .returning()

    if (resolvedMentions.length > 0) {
      await persistArtifactMentions(tx, {
        messageId: userMsg.id,
        conversationId: resolvedConvId,
        mentions: resolvedMentions,
      })
    }

    if (createAttachmentIds?.length) {
      for (const id of createAttachmentIds) {
        await tx
          .update(attachments)
          .set({ messageId: userMsg.id })
          .where(eq(attachments.id, id))
      }
    }

    const comparisonRunIds: string[] = []
    const runIdByTarget = new Map<number, string>()
    for (let t = 0; t < planned.length; t++) {
      const [run] = await tx
        .insert(comparisonRuns)
        .values({
          conversationId: resolvedConvId,
          userMessageId: userMsg.id,
          modelIds: data.modelIds,
          status: 'running',
        })
        .returning()
      comparisonRunIds.push(run.id)
      runIdByTarget.set(t, run.id)
    }

    const rows: PreflightRow[] = []
    const reservations: Array<{
      generationRunId: string
      modelId: string
      amount: number
    }> = []
    for (const gen of comparePlan.generations) {
      const target = planned[gen.targetIndex]
      const pricing = modelCosts.get(gen.modelId)
      if (!pricing) throw new AppError('Model tidak valid.', 400, 'ERR-003')
      const [assistantMsg] = await tx
        .insert(messages)
        .values({
          conversationId: resolvedConvId,
          role: 'assistant',
          content: '',
        })
        .returning()
      const genId = crypto.randomUUID()
      const source =
        target.type === 'revise'
          ? loadedSources.find((s) => s.artifactId === target.artifactId)
          : undefined
      await tx.insert(generationRuns).values({
        id: genId,
        messageId: assistantMsg.id,
        requestMessageId: userMsg.id,
        comparisonRunId: runIdByTarget.get(gen.targetIndex) as string,
        conversationId: resolvedConvId,
        modelId: gen.modelId,
        routerModelId: pricing.routerModelId,
        skillId: target.profile.skillId,
        status: 'streaming',
        startedAt: new Date(),
        sourceArtifactId: source?.artifactId ?? null,
        sourceVersionId: source?.versionId ?? null,
        designFrameId:
          target.type === 'revise' ? (target.frameId ?? null) : null,
      })
      reservations.push({
        generationRunId: genId,
        modelId: gen.modelId,
        amount: pricing.cost,
      })
      rows.push({
        assistantMsgId: assistantMsg.id,
        genId,
        targetIndex: gen.targetIndex,
        modelId: gen.modelId,
        comparisonRunId: runIdByTarget.get(gen.targetIndex) as string,
      })
    }

    signal.throwIfAborted()
    await reserveGenerationBatchCredits(tx, { userId, reservations })

    return {
      convId: resolvedConvId,
      userMsgId: userMsg.id,
      rows,
      comparisonRunIds,
      createdNew,
    }
  })

  const shouldAutoTitle = !data.conversationId || preflight.createdNew
  if (shouldAutoTitle) {
    void autoTitleConversation(preflight.convId, data.content)
  } else {
    const [existing] = await db
      .select()
      .from(conversations)
      .where(eq(conversations.id, preflight.convId))
    if (!existing?.title || existing.title === 'New Chat') {
      void autoTitleConversation(preflight.convId, data.content)
    }
  }

  try {
    const mentionSources =
      resolvedMentions.length > 0
        ? await loadArtifactMentionSources(resolvedMentions)
        : []
    const workerInputs: ArtifactWorkerInput[] = []
    for (const row of preflight.rows) {
      const target = planned[row.targetIndex]
      const pricing = modelCosts.get(row.modelId)
      if (!pricing) throw new AppError('Model tidak valid.', 400, 'ERR-003')
      const aiMessages: ModelMessage[] = (
        await buildModelHistory(preflight.convId)
      ).filter((m) => !(m.role === 'assistant' && m.content === ''))
      if (mentionSources.length > 0) {
        const mentionContextMsg = buildMentionContext(mentionSources)
        const lastUserIdx = aiMessages.findLastIndex((m) => m.role === 'user')
        if (lastUserIdx >= 0) {
          aiMessages.splice(lastUserIdx, 0, mentionContextMsg)
        } else {
          aiMessages.push(mentionContextMsg)
        }
      }
      let systemPrompt: string
      let workerProfile = target.profile
      let workerOperation: 'create' | 'fork' = 'create'
      let sourceIds: Pick<
        ArtifactWorkerInput,
        | 'artifactId'
        | 'sourceArtifactId'
        | 'sourceVersionId'
        | 'expectedCurrentVersionId'
      > = {}
      if (target.type === 'revise') {
        const source = loadedSources.find(
          (s) => s.artifactId === target.artifactId,
        )
        if (!source) throw new AppError('Source not loaded', 500, 'ERR-013')
        workerProfile = source.profile
        systemPrompt = workerProfile.buildRevisionSystemPrompt({
          instruction: data.content,
          sourceMarkdown: source.sourceMarkdown,
          ragSuffix: '',
        })
        workerOperation = 'fork'
        sourceIds = {
          sourceArtifactId: source.artifactId,
          sourceVersionId: source.versionId,
          expectedCurrentVersionId: source.expectedCurrentVersionId,
        }
      } else {
        systemPrompt = target.profile.buildSystemPrompt({
          userContent: data.content,
          ragSuffix: createRagSuffix,
        })
        if (createFileParts.length) {
          for (let i = aiMessages.length - 1; i >= 0; i--) {
            if (aiMessages[i].role === 'user') {
              const current = aiMessages[i]
              if (typeof current.content === 'string') {
                current.content = [
                  { type: 'text', text: data.content },
                  ...createFileParts,
                ] as ModelMessage['content']
              }
              break
            }
          }
        }
      }
      workerInputs.push({
        profile: workerProfile,
        operation: workerOperation,
        userId,
        convId: preflight.convId,
        assistantMsgId: row.assistantMsgId,
        genId: row.genId,
        modelId: row.modelId,
        routerModelId: pricing.routerModelId,
        comparisonRunId: row.comparisonRunId,
        cost: pricing.cost,
        userContent: data.content,
        aiMessages,
        systemPrompt,
        startTime: Date.now(),
        fanOut,
        revisionCount,
        contextCount: 0,
        mentionCount: 0,
        ...sourceIds,
      })
    }

    const jobs = startCompareWorkers(workerInputs, signal)
    const settled = await Promise.allSettled(jobs.map((job) => job.response))
    const responses: Response[] = []
    const generationIds = preflight.rows.map((r) => r.genId)
    for (let i = 0; i < settled.length; i++) {
      const result = settled[i]
      if (result.status === 'fulfilled') {
        responses.push(result.value)
      } else {
        const worker = jobs[i].worker
        try {
          const won = await finalizeTerminalRun({
            genId: worker.genId,
            status: 'failed',
            error: { message: worker.profile.failureMessage, code: 'ERR-016' },
          })
          if (won) {
            await refundCredits({
              userId,
              generationRunId: worker.genId,
              modelId: worker.modelId,
              amount: worker.cost,
            })
          }
        } catch {
          logServerFailure('inference.artifact_settlement_failed')
        }
        logArtifactLifecycle({
          generationId: worker.genId,
          conversationId: worker.convId,
          messageId: worker.assistantMsgId,
          operation: worker.operation,
          kind: worker.profile.kind,
          phase: 'terminal',
          status: 'failed',
          code: 'ERR-016',
        })
      }
    }
    if (responses.length === 0) {
      throw new AppError('Gagal memulai generasi Compare.', 500, 'ERR-016')
    }

    void settleCompareArtifactRuns({
      comparisonRunIds: preflight.comparisonRunIds,
      generationIds,
    }).catch(() => logServerFailure('inference.comparison_barrier_failed'))

    return multiplexCompareArtifactResponses(responses, {
      conversationId: preflight.convId,
      comparisonRunIds: preflight.comparisonRunIds,
      artifactKind: planned[0].kind,
    })
  } catch (workerSetupError) {
    for (const row of preflight.rows) {
      const pricing = modelCosts.get(row.modelId)
      try {
        await db
          .update(generationRuns)
          .set({ status: 'failed', completedAt: new Date() })
          .where(eq(generationRuns.id, row.genId))
        await refundCredits({
          userId,
          generationRunId: row.genId,
          modelId: row.modelId,
          amount: pricing?.cost ?? 0,
        })
      } catch {
        logServerFailure('inference.artifact_settlement_failed')
      }
    }
    throw workerSetupError
  }
}
