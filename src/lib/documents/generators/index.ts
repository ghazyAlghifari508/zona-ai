import { createHash } from 'node:crypto'
import {
  ARTIFACT_MIME_TYPE_BY_KIND,
  type ArtifactMimeType,
} from '../../artifacts/contracts'
import { validateGeneratedBinary } from '../binary-validator'
import { withDocumentGenerationCapacity } from '../concurrency'
import {
  type DocumentFormat,
  type DocumentSpec,
  sanitizeDocumentFilename,
} from '../spec'
import { generateDocxBuffer } from './docx'
import { generatePdfBuffer } from './pdf'
import { generateXlsxBuffer } from './xlsx'

if (typeof window !== 'undefined') {
  throw new Error('src/lib/documents/generators/index.ts is server-only')
}

export type GeneratedDocumentBinary = {
  format: DocumentFormat
  bytes: Buffer
  fileName: string
  mimeType: ArtifactMimeType
  fileSize: number
  sha256: string
}

export async function generateDocumentBinary(
  spec: DocumentSpec,
  options: { signal?: AbortSignal } = {},
): Promise<GeneratedDocumentBinary> {
  return withDocumentGenerationCapacity(
    async (signal) => {
      let bytes: Buffer
      if (spec.format === 'pdf') {
        bytes = await generatePdfBuffer(spec, signal)
      } else if (spec.format === 'docx') {
        bytes = await generateDocxBuffer(spec, signal)
      } else {
        bytes = await generateXlsxBuffer(spec, signal)
      }

      const validation = validateGeneratedBinary(bytes, spec.format)
      if (!validation.ok) {
        throw new Error(`Binary validation failed: ${validation.reason}`)
      }

      const fileName = sanitizeDocumentFilename(
        spec.fileName,
        spec.format,
        spec.title,
      )
      const mimeType = ARTIFACT_MIME_TYPE_BY_KIND[spec.format]
      const sha256 = createHash('sha256').update(bytes).digest('hex')

      return {
        format: spec.format,
        bytes,
        fileName,
        mimeType,
        fileSize: bytes.byteLength,
        sha256,
      }
    },
    { signal: options.signal },
  )
}
