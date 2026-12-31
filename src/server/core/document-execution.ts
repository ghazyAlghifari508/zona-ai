import { streamText } from 'ai'
import { nineRouter } from '../../lib/ai/9router'
import type { ArtifactStreamEvent } from '../../lib/ai/artifact-stream'
import {
  type ArtifactDescriptor,
  isNativeDocumentKind,
} from '../../lib/artifacts/contracts'
import { db } from '../../lib/db/index'
import { createDocumentFenceInterceptor } from '../../lib/documents/fence-stream'
import { generateDocumentBinary } from '../../lib/documents/generators/index'
import { MAX_DOCUMENT_SPEC_BYTES } from '../../lib/documents/limits'
import {
  createDocumentToolController,
  type DocumentToolController,
  type GenerateDocumentEnvelope,
} from '../../lib/documents/tool'
import { AppError } from '../../lib/utils/errors'
import {
  assertNativeDocumentStorageQuota,
  commitNativeDocumentArtifact,
} from './artifact-finalization'
import {
  getOwnedArtifact,
  getOwnedArtifactVersion,
} from './artifact-repository'

if (typeof window !== 'undefined') {
  throw new Error('src/server/core/document-execution.ts is server-only')
}

export type NativeDocumentRunContext = {
  userId: string
  conversationId: string
  messageId: string
  generationId: string
  modelId: string
  routerModelId: string
  isCompare?: boolean
  comparisonRunId?: string
  signal?: AbortSignal
  onEvent?: (event: ArtifactStreamEvent) => void
}

async function generateAndPersistNativeDocument(
  ctx: NativeDocumentRunContext,
  envelope: GenerateDocumentEnvelope,
): Promise<ArtifactDescriptor> {
  const { spec } = envelope
  const operation: 'create' | 'revise' | 'fork' =
    envelope.mode === 'revise'
      ? ctx.isCompare
        ? 'fork'
        : 'revise'
      : envelope.mode === 'convert'
        ? 'fork'
        : 'create'

  const emit = (
    phase: 'preparing' | 'generating' | 'validating' | 'saving' | 'completed',
  ) => {
    ctx.onEvent?.({
      type: 'artifact-status',
      generationId: ctx.generationId,
      modelId: ctx.modelId,
      kind: spec.format,
      operation,
      phase,
      ...(ctx.comparisonRunId ? { comparisonRunId: ctx.comparisonRunId } : {}),
      ...(envelope.sourceArtifactId
        ? { sourceArtifactId: envelope.sourceArtifactId }
        : {}),
      ...(envelope.sourceVersionId
        ? { sourceVersionId: envelope.sourceVersionId }
        : {}),
    })
  }

  let expectedCurrentVersionId: string | undefined
  if (envelope.mode === 'revise' || envelope.mode === 'convert') {
    const sourceArtifactId = envelope.sourceArtifactId
    const sourceVersionId = envelope.sourceVersionId
    if (!sourceArtifactId || !sourceVersionId) {
      throw new AppError(
        'sourceArtifactId and sourceVersionId are required.',
        400,
        'ERR-003',
      )
    }
    const source = await getOwnedArtifactVersion({
      userId: ctx.userId,
      artifactId: sourceArtifactId,
      versionId: sourceVersionId,
    })
    if (source.conversationId !== ctx.conversationId) {
      throw new AppError('Forbidden', 403, 'ERR-003')
    }
    if (!isNativeDocumentKind(source.kind)) {
      throw new AppError(
        'Only PDF, DOCX, and XLSX artifacts can be revised or converted with this tool.',
        400,
        'ERR-003',
      )
    }
    if (envelope.mode === 'revise') {
      if (source.kind !== spec.format) {
        throw new AppError(
          `Revision format must match source format (${source.kind}). Use mode="convert" to change formats.`,
          400,
          'ERR-003',
        )
      }
      if (!ctx.isCompare) {
        const detail = await getOwnedArtifact({
          userId: ctx.userId,
          artifactId: sourceArtifactId,
        })
        if (detail.currentVersionId !== sourceVersionId) {
          throw new AppError(
            'Document changed during generation. Reference the latest version and try again.',
            409,
            'ERR-003',
          )
        }
        expectedCurrentVersionId = detail.currentVersionId
      }
    } else if (source.kind === spec.format) {
      throw new AppError(
        `Target format matches source format (${source.kind}). Use mode="revise" instead.`,
        400,
        'ERR-003',
      )
    }
  }

  await assertNativeDocumentStorageQuota(db, {
    userId: ctx.userId,
    conversationId: ctx.conversationId,
    additionalBytes: 0,
  })
  emit('validating')
  const generated = await generateDocumentBinary(spec, { signal: ctx.signal })

  emit('saving')
  const bytes = new Uint8Array(generated.bytes.byteLength)
  bytes.set(generated.bytes)
  const common = {
    userId: ctx.userId,
    conversationId: ctx.conversationId,
    messageId: ctx.messageId,
    generationId: ctx.generationId,
    kind: spec.format,
    title: spec.title,
    modelId: ctx.modelId,
    routerModelId: ctx.routerModelId,
    fileName: generated.fileName,
    mimeType: generated.mimeType,
    sourceSpec: spec,
    bytes,
    changeSummary: envelope.changeSummary,
  } as const

  const descriptor =
    operation === 'revise'
      ? await commitNativeDocumentArtifact({
          ...common,
          mode: 'revise',
          artifactId: envelope.sourceArtifactId as string,
          sourceVersionId: envelope.sourceVersionId as string,
          expectedCurrentVersionId: expectedCurrentVersionId as string,
        })
      : operation === 'fork'
        ? await commitNativeDocumentArtifact({
            ...common,
            mode: 'fork',
            sourceArtifactId: envelope.sourceArtifactId as string,
            sourceVersionId: envelope.sourceVersionId as string,
          })
        : await commitNativeDocumentArtifact({
            ...common,
            mode: 'create',
          })

  ctx.onEvent?.({
    type: 'artifact-created',
    generationId: ctx.generationId,
    modelId: ctx.modelId,
    kind: descriptor.kind,
    operation,
    ...(ctx.comparisonRunId ? { comparisonRunId: ctx.comparisonRunId } : {}),
    ...(envelope.sourceArtifactId
      ? { sourceArtifactId: envelope.sourceArtifactId }
      : {}),
    ...(envelope.sourceVersionId
      ? { sourceVersionId: envelope.sourceVersionId }
      : {}),
    artifactId: descriptor.artifactId,
    versionId: descriptor.versionId,
    title: descriptor.title,
    version: descriptor.version,
    messageId: ctx.messageId,
    conversationId: ctx.conversationId,
    routerModelId: ctx.routerModelId,
    summary: descriptor.title,
    artifact: {
      attachmentId: descriptor.attachmentId,
      fileName: descriptor.fileName,
      fileSize: descriptor.fileSize,
      mimeType: descriptor.mimeType,
    },
  })
  emit('completed')

  return descriptor
}

export function createRunDocumentController(
  ctx: NativeDocumentRunContext,
): DocumentToolController {
  return createDocumentToolController({
    generationId: ctx.generationId,
    modelId: ctx.modelId,
    onEvent: ctx.onEvent,
    onGenerate: (envelope) => generateAndPersistNativeDocument(ctx, envelope),
  })
}

function unwrapJsonFence(raw: string): string {
  const trimmed = raw.trim()
  const fenced = /^```(?:[a-zA-Z0-9_-]+)?\s*\n([\s\S]*?)\n?```$/.exec(trimmed)
  return fenced ? fenced[1].trim() : trimmed
}

export function createDocumentFenceRunner(options: {
  controller: DocumentToolController
  generationId: string
  modelId: string
  routerModelId: string
  comparisonRunId?: string
  signal?: AbortSignal
  onText: (delta: string) => void
  onEvent?: (event: ArtifactStreamEvent) => void
}) {
  let pendingTask: Promise<void> | null = null
  let handledFence = false

  const emitStatus = (
    kind: 'pdf' | 'docx' | 'xlsx',
    phase: 'preparing' | 'generating' | 'failed',
    message?: string,
  ) => {
    options.onEvent?.({
      type: 'artifact-status',
      generationId: options.generationId,
      modelId: options.modelId,
      kind,
      operation: 'create',
      phase,
      ...(options.comparisonRunId
        ? { comparisonRunId: options.comparisonRunId }
        : {}),
      ...(message ? { message } : {}),
    })
  }

  const processPayload = async (rawJson: string) => {
    const firstAttempt = await options.controller.executeRaw(rawJson)
    if (firstAttempt.ok || !firstAttempt.retryAllowed) return

    const correctionIssues = (firstAttempt.issues ?? []).join('\n- ')
    emitStatus('pdf', 'generating')
    try {
      const correction = streamText({
        model: nineRouter(options.routerModelId),
        system:
          'Return ONLY one corrected JSON object matching the ZonaLLM document envelope schema {"mode":"create"|"revise"|"convert","sourceArtifactId?":"uuid","sourceVersionId?":"uuid","changeSummary?":"...","document":{...}}. No prose, no markdown fences, no commentary.',
        messages: [
          {
            role: 'user',
            content: `The previous document JSON failed validation:\n- ${correctionIssues}\n\nOriginal JSON:\n${rawJson}\n\nReturn the corrected JSON object only.`,
          },
        ],
        abortSignal: options.signal,
      })
      let corrected = ''
      let totalBytes = 0
      const reader = correction.textStream.getReader()
      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          totalBytes += Buffer.byteLength(value, 'utf8')
          if (totalBytes > MAX_DOCUMENT_SPEC_BYTES) {
            await reader.cancel()
            emitStatus(
              'pdf',
              'failed',
              'Spesifikasi dokumen perbaikan melebihi batas ukuran.',
            )
            return
          }
          corrected += value
        }
      } finally {
        try {
          reader.releaseLock()
        } catch {}
      }
      await options.controller.executeRaw(unwrapJsonFence(corrected))
    } catch {
      emitStatus(
        'pdf',
        'failed',
        'Format spesifikasi dokumen dari model tidak valid.',
      )
      options.onEvent?.({
        type: 'artifact-error',
        generationId: options.generationId,
        modelId: options.modelId,
        kind: 'pdf',
        operation: 'create',
        code: 'ERR-016',
        retryable: false,
        message: 'Format spesifikasi dokumen dari model tidak valid.',
      })
    }
  }

  const interceptor = createDocumentFenceInterceptor({
    onText: options.onText,
    onFenceStart: () => {
      // Wait for format sniffing before displaying a format-specific label.
    },
    onFormatDetected: (format) => {
      emitStatus(format, 'preparing')
    },
    onFenceOverflow: () => {
      handledFence = true
      emitStatus('pdf', 'failed', 'Spesifikasi dokumen melebihi batas ukuran.')
      options.onEvent?.({
        type: 'artifact-error',
        generationId: options.generationId,
        modelId: options.modelId,
        kind: 'pdf',
        operation: 'create',
        code: 'ERR-016',
        retryable: false,
        message: 'Spesifikasi dokumen melebihi batas ukuran.',
      })
    },
    onFenceComplete: (rawJson) => {
      if (handledFence) return
      handledFence = true
      pendingTask = processPayload(rawJson)
    },
  })

  return {
    push(delta: string) {
      interceptor.push(delta)
    },
    flush() {
      interceptor.flush()
    },
    hasSawFence() {
      return interceptor.hasSawFence()
    },
    async waitForCompletion() {
      if (pendingTask) await pendingTask
    },
  }
}
