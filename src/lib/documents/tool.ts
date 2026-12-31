import { tool } from 'ai'
import { z } from 'zod'
import type { ArtifactStreamEvent } from '../ai/artifact-stream'
import {
  type ArtifactDescriptor,
  isNativeDocumentKind,
} from '../artifacts/contracts'
import {
  MAX_DOCUMENT_CORRECTION_ATTEMPTS,
  MAX_DOCUMENT_GENERATIONS_PER_RUN,
  MAX_DOCUMENT_SPEC_BYTES,
} from './limits'
import { DOCUMENT_TOOL_DESCRIPTION } from './prompt'
import {
  type DocumentFormat,
  type DocumentSpec,
  parseDocumentSpec,
} from './spec'

export const GENERATE_DOCUMENT_TOOL_NAME = 'generate_document'

const documentPayloadSchema = z.union([
  z.record(z.string(), z.unknown()),
  z.string().max(MAX_DOCUMENT_SPEC_BYTES),
])

export const generateDocumentEnvelopeSchema = z.object({
  mode: z.enum(['create', 'revise', 'convert']).default('create'),
  sourceArtifactId: z.string().uuid().optional(),
  sourceVersionId: z.string().uuid().optional(),
  changeSummary: z.string().trim().min(1).max(200).optional(),
  document: documentPayloadSchema.describe(
    'Structured document specification object matching PDF, DOCX, or XLSX schema.',
  ),
})

export type GenerateDocumentEnvelope = {
  mode: 'create' | 'revise' | 'convert'
  sourceArtifactId?: string
  sourceVersionId?: string
  changeSummary?: string
  spec: DocumentSpec
}

function parseJsonIfString(value: unknown): unknown {
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

export function readGenerateDocumentInput(
  raw: unknown,
):
  | { ok: true; envelope: GenerateDocumentEnvelope }
  | { ok: false; issues: string[] } {
  const input = parseJsonIfString(raw)
  if (!input || typeof input !== 'object') {
    return {
      ok: false,
      issues: ['Document generation input must be a valid JSON object'],
    }
  }

  const envelopeCheck = generateDocumentEnvelopeSchema.safeParse(input)
  if (envelopeCheck.success) {
    const docRaw = parseJsonIfString(envelopeCheck.data.document)
    if (docRaw === null) {
      return { ok: false, issues: ['document field is not valid JSON'] }
    }
    const specCheck = parseDocumentSpec(docRaw)
    if (!specCheck.ok) {
      return { ok: false, issues: specCheck.issues }
    }
    if (
      (envelopeCheck.data.mode === 'revise' ||
        envelopeCheck.data.mode === 'convert') &&
      (!envelopeCheck.data.sourceArtifactId ||
        !envelopeCheck.data.sourceVersionId)
    ) {
      return {
        ok: false,
        issues: [
          `mode="${envelopeCheck.data.mode}" requires both sourceArtifactId and sourceVersionId`,
        ],
      }
    }
    return {
      ok: true,
      envelope: {
        mode: envelopeCheck.data.mode,
        sourceArtifactId: envelopeCheck.data.sourceArtifactId,
        sourceVersionId: envelopeCheck.data.sourceVersionId,
        changeSummary: envelopeCheck.data.changeSummary,
        spec: specCheck.spec,
      },
    }
  }

  // Some OpenAI-compatible models omit the { document } wrapper and pass the spec directly.
  const directCheck = parseDocumentSpec(input)
  if (directCheck.ok) {
    return {
      ok: true,
      envelope: {
        mode: 'create',
        spec: directCheck.spec,
      },
    }
  }

  return {
    ok: false,
    issues: envelopeCheck.error.issues.slice(0, 6).map((issue) => {
      const path = issue.path.length > 0 ? `${issue.path.join('.')}: ` : ''
      return `${path}${issue.message}`
    }),
  }
}

export type DocumentToolExecutionOutcome =
  | {
      ok: true
      artifactId: string
      versionId: string
      attachmentId: string
      fileName: string
      fileSize: number
      format: DocumentFormat
      version: number
      mimeType: string
    }
  | {
      ok: false
      error: string
      issues?: string[]
      retryAllowed?: boolean
    }

export type DocumentGenerationHandler = (
  envelope: GenerateDocumentEnvelope,
) => Promise<DocumentToolExecutionOutcome>

export type DocumentToolController = {
  committedArtifact: ArtifactDescriptor | null
  correctionAttempts: number
  lastError: string | null
  executeRaw(rawInput: unknown): Promise<DocumentToolExecutionOutcome>
  buildTool: () => ReturnType<typeof createGenerateDocumentTool>
}

function createGenerateDocumentTool(
  executeRaw: (rawInput: unknown) => Promise<DocumentToolExecutionOutcome>,
) {
  return tool({
    description: DOCUMENT_TOOL_DESCRIPTION,
    inputSchema: generateDocumentEnvelopeSchema,
    execute: async (input) => {
      void MAX_DOCUMENT_GENERATIONS_PER_RUN
      return executeRaw(input)
    },
  })
}

export function createDocumentToolController(options: {
  generationId: string
  modelId: string
  onEvent?: (event: ArtifactStreamEvent) => void
  onGenerate: (
    envelope: GenerateDocumentEnvelope,
  ) => Promise<ArtifactDescriptor>
}): DocumentToolController {
  let committedArtifact: ArtifactDescriptor | null = null
  let correctionAttempts = 0
  let lastError: string | null = null

  const emitStatus = (
    kind: DocumentFormat,
    operation: 'create' | 'revise' | 'fork',
    phase:
      | 'preparing'
      | 'generating'
      | 'validating'
      | 'saving'
      | 'completed'
      | 'failed'
      | 'cancelled',
    message?: string,
  ) => {
    options.onEvent?.({
      type: 'artifact-status',
      generationId: options.generationId,
      modelId: options.modelId,
      kind,
      operation,
      phase,
      ...(message ? { message } : {}),
    })
  }

  const executeRaw = async (
    rawInput: unknown,
  ): Promise<DocumentToolExecutionOutcome> => {
    if (committedArtifact) {
      return {
        ok: false,
        error: `A file (${committedArtifact.fileName}) was already generated in this turn. Ask the user to send a separate message for another file.`,
        retryAllowed: false,
      }
    }

    const parsed = readGenerateDocumentInput(rawInput)
    if (!parsed.ok) {
      correctionAttempts += 1
      const canRetry = correctionAttempts <= MAX_DOCUMENT_CORRECTION_ATTEMPTS
      lastError = 'Format spesifikasi dokumen dari model tidak valid.'
      if (!canRetry) {
        emitStatus('pdf', 'create', 'failed', lastError)
      }
      return {
        ok: false,
        error: 'Document specification failed validation.',
        issues: parsed.issues,
        retryAllowed: canRetry,
      }
    }

    const { envelope } = parsed
    const operation: 'create' | 'revise' | 'fork' =
      envelope.mode === 'revise'
        ? 'revise'
        : envelope.mode === 'convert'
          ? 'fork'
          : 'create'

    try {
      emitStatus(envelope.spec.format, operation, 'generating')
      const descriptor = await options.onGenerate(envelope)
      if (!isNativeDocumentKind(descriptor.kind)) {
        throw new Error('Unexpected non-document artifact descriptor')
      }
      committedArtifact = descriptor
      lastError = null
      return {
        ok: true,
        artifactId: descriptor.artifactId,
        versionId: descriptor.versionId,
        attachmentId: descriptor.attachmentId,
        fileName: descriptor.fileName,
        fileSize: descriptor.fileSize,
        format: envelope.spec.format,
        version: descriptor.version,
        mimeType: descriptor.mimeType,
      }
    } catch (error) {
      const message =
        error instanceof Error && error.message
          ? error.message
          : 'Gagal membuat file dokumen.'
      lastError = message
      emitStatus(envelope.spec.format, operation, 'failed', message)
      options.onEvent?.({
        type: 'artifact-error',
        generationId: options.generationId,
        modelId: options.modelId,
        kind: envelope.spec.format,
        operation,
        code: 'ERR-016',
        retryable: false,
        message,
      })
      return {
        ok: false,
        error: message,
        retryAllowed: false,
      }
    }
  }

  return {
    get committedArtifact() {
      return committedArtifact
    },
    get correctionAttempts() {
      return correctionAttempts
    },
    get lastError() {
      return lastError
    },
    executeRaw,
    buildTool() {
      return createGenerateDocumentTool(executeRaw)
    },
  }
}
