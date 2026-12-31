import { z } from 'zod'
import {
  DESIGN_CANVAS_MIME_TYPE,
  designCanvasLayoutStateSchema,
  designMetaSchema,
} from '../design/contracts'
import { ARTIFACT_TITLE_MAX_LENGTH } from '../utils/constants'

export const LEGACY_ARTIFACT_KINDS = [
  'prd',
  'agent-skill',
  'checklist',
] as const
export const NATIVE_DOCUMENT_KINDS = ['pdf', 'docx', 'xlsx'] as const
export const DESIGN_CANVAS_KINDS = ['design-canvas'] as const
export const ARTIFACT_KINDS = [
  ...LEGACY_ARTIFACT_KINDS,
  ...NATIVE_DOCUMENT_KINDS,
  ...DESIGN_CANVAS_KINDS,
] as const
export const ARTIFACT_OPERATION_TYPES = ['create', 'revise'] as const

export type LegacyArtifactKind = (typeof LEGACY_ARTIFACT_KINDS)[number]
export type NativeDocumentKind = (typeof NATIVE_DOCUMENT_KINDS)[number]
export type DesignCanvasKind = (typeof DESIGN_CANVAS_KINDS)[number]
export type ArtifactKind = (typeof ARTIFACT_KINDS)[number]
export type ArtifactOperationType = (typeof ARTIFACT_OPERATION_TYPES)[number]

export const DOCX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document' as const
export const XLSX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' as const
export const PDF_MIME_TYPE = 'application/pdf' as const
export const MARKDOWN_MIME_TYPE = 'text/markdown' as const
export { DESIGN_CANVAS_MIME_TYPE }

export const ALL_ARTIFACT_MIME_TYPES = [
  MARKDOWN_MIME_TYPE,
  PDF_MIME_TYPE,
  DOCX_MIME_TYPE,
  XLSX_MIME_TYPE,
  DESIGN_CANVAS_MIME_TYPE,
] as const

export type ArtifactMimeType = (typeof ALL_ARTIFACT_MIME_TYPES)[number]

export const ARTIFACT_MIME_TYPE_BY_KIND: Record<
  ArtifactKind,
  ArtifactMimeType
> = {
  prd: MARKDOWN_MIME_TYPE,
  'agent-skill': MARKDOWN_MIME_TYPE,
  checklist: MARKDOWN_MIME_TYPE,
  pdf: PDF_MIME_TYPE,
  docx: DOCX_MIME_TYPE,
  xlsx: XLSX_MIME_TYPE,
  'design-canvas': DESIGN_CANVAS_MIME_TYPE,
}

export function isNativeDocumentKind(kind: string): kind is NativeDocumentKind {
  return (NATIVE_DOCUMENT_KINDS as readonly string[]).includes(kind)
}

export function isDesignCanvasKind(kind: string): kind is DesignCanvasKind {
  return (DESIGN_CANVAS_KINDS as readonly string[]).includes(kind)
}

export function isValidMimeForArtifactKind(
  kind: ArtifactKind,
  mimeType: string,
): mimeType is ArtifactMimeType {
  return ARTIFACT_MIME_TYPE_BY_KIND[kind] === mimeType
}

export type StoredObjectLocator = {
  bucket: string
  key: string
}

export const artifactIdSchema = z.string().uuid()
export const artifactVersionIdSchema = z.string().uuid()

export const artifactDescriptorSchema = z.object({
  artifactId: artifactIdSchema,
  versionId: artifactVersionIdSchema,
  attachmentId: z.string().uuid(),
  generationId: z.string().uuid(),
  kind: z.enum(ARTIFACT_KINDS),
  title: z.string().trim().min(1).max(ARTIFACT_TITLE_MAX_LENGTH),
  fileName: z.string().trim().min(1).max(120),
  fileSize: z.number().int().nonnegative(),
  mimeType: z.enum(ALL_ARTIFACT_MIME_TYPES),
  version: z.number().int().positive(),
  modelId: z.string().min(1),
  routerModelId: z.string().min(1),
  designMeta: designMetaSchema.optional(),
})

export type ArtifactDescriptor = z.infer<typeof artifactDescriptorSchema>

export const artifactVersionDescriptorSchema = artifactDescriptorSchema
  .omit({ artifactId: true, kind: true })
  .extend({
    sourceVersionId: artifactVersionIdSchema.nullable(),
    changeSummary: z.string().min(1),
    createdAt: z.date(),
  })

export type ArtifactVersionDescriptor = z.infer<
  typeof artifactVersionDescriptorSchema
>

export const artifactSummarySchema = artifactDescriptorSchema
  .pick({
    artifactId: true,
    kind: true,
    title: true,
    attachmentId: true,
    fileName: true,
    fileSize: true,
    mimeType: true,
    modelId: true,
    routerModelId: true,
    designMeta: true,
  })
  .extend({
    currentVersionId: artifactVersionIdSchema,
    currentVersion: z.number().int().positive(),
    versionCount: z.number().int().positive(),
    updatedAt: z.date(),
  })

export type ArtifactSummary = z.infer<typeof artifactSummarySchema>

export const artifactDetailSchema = artifactSummarySchema.extend({
  createdAt: z.date(),
  versions: z.array(artifactVersionDescriptorSchema),
  layoutState: designCanvasLayoutStateSchema.nullable().optional(),
})

export type ArtifactDetail = z.infer<typeof artifactDetailSchema>
