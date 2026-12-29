import { z } from 'zod'
import { accessModeSchema } from './access-classification'
import {
  adminModelIdSchema,
  benchmarkUrlSchema,
  MAX_CREDIT_COST,
} from './admin-model-input'
import { capabilityStatusMapSchema } from './capabilities'
import { routingProfileSchema } from './catalog-contract'
import { intelligenceIndexSchema } from './intelligence'
import { providerIconKeySchema } from './provider-icons'

export const MODEL_TRANSFER_FORMAT = 'zonallm-models'
export const MODEL_TRANSFER_VERSION = 1
export const MAX_MODEL_IMPORT_BYTES = 512 * 1024
export const MAX_MODEL_IMPORT_RECORDS = 500

export const portableBenchmarkSchema = z
  .object({
    sourceUrl: benchmarkUrlSchema.nullable(),
    version: z.string().trim().max(80).nullable(),
    verifiedAt: z.iso.date().nullable(),
  })
  .strict()

export const portableModelConfigSchema = z
  .object({
    upstreamModelId: adminModelIdSchema,
    displayName: z.string().trim().min(1).max(120),
    provider: z.string().trim().min(1).max(80),
    vendor: z.string().trim().min(1).max(80),
    description: z.string().trim().max(500),
    searchAliases: z.array(z.string().trim().min(1).max(80)).max(30),
    iconKey: providerIconKeySchema.nullable(),
    intelligenceIndex: intelligenceIndexSchema,
    benchmark: portableBenchmarkSchema,
    accessMode: accessModeSchema.optional(),
    capabilities: capabilityStatusMapSchema,
    enabled: z.boolean(),
    creditCost: z.number().int().min(0).max(MAX_CREDIT_COST).optional(),
    contextWindow: z.number().int().positive().max(100_000_000).nullable(),
    maxOutput: z.number().int().positive().max(100_000_000).nullable(),
    routingPriority: z.number().int().min(-10_000).max(10_000),
    routingProfile: routingProfileSchema,
  })
  .strict()

export type PortableModelConfig = z.infer<typeof portableModelConfigSchema>

export const modelExportDocumentSchema = z
  .object({
    format: z.literal(MODEL_TRANSFER_FORMAT),
    version: z.literal(MODEL_TRANSFER_VERSION),
    exportedAt: z.iso.datetime(),
    models: z.array(portableModelConfigSchema).max(MAX_MODEL_IMPORT_RECORDS),
  })
  .strict()

export type ModelExportDocument = z.infer<typeof modelExportDocumentSchema>

export const modelImportEnvelopeSchema = z
  .object({
    format: z.literal(MODEL_TRANSFER_FORMAT),
    version: z.literal(MODEL_TRANSFER_VERSION),
    exportedAt: z.iso.datetime(),
    models: z.array(z.unknown()).max(MAX_MODEL_IMPORT_RECORDS),
  })
  .strict()

export type ModelImportEnvelope = z.infer<typeof modelImportEnvelopeSchema>

export const modelImportModeSchema = z.enum(['add_missing', 'add_and_update'])
export type ModelImportMode = z.infer<typeof modelImportModeSchema>

export const modelImportAvailabilitySchema = z.enum([
  'available',
  'absent',
  'unknown',
])
export type ModelImportAvailability = z.infer<
  typeof modelImportAvailabilitySchema
>

export const modelImportActionSchema = z.enum(['create', 'update', 'unchanged'])
export type ModelImportAction = z.infer<typeof modelImportActionSchema>

export const modelImportPreviewRecordSchema = z
  .object({
    upstreamModelId: z.string().min(1),
    displayName: z.string().min(1),
    vendor: z.string().min(1),
    provider: z.string().min(1),
    iconKey: providerIconKeySchema.nullable(),
    enabled: z.boolean(),
    action: modelImportActionSchema,
    changes: z.array(z.string()),
    availability: modelImportAvailabilitySchema,
    availabilityMessage: z.string().nullable(),
    willEnable: z.boolean(),
    willSaveDisabled: z.boolean(),
  })
  .strict()

export type ModelImportPreviewRecord = z.infer<
  typeof modelImportPreviewRecordSchema
>

export const modelImportPreviewCountsSchema = z
  .object({
    total: z.number().int().min(0),
    create: z.number().int().min(0),
    update: z.number().int().min(0),
    unchanged: z.number().int().min(0),
    unavailable: z.number().int().min(0),
    blockedActivation: z.number().int().min(0),
    invalid: z.number().int().min(0),
    conflict: z.number().int().min(0),
  })
  .strict()

export const modelImportInvalidRecordSchema = z
  .object({
    index: z.number().int().min(1),
    upstreamModelId: z.string().nullable(),
    message: z.string().min(1),
  })
  .strict()

export type ModelImportInvalidRecord = z.infer<
  typeof modelImportInvalidRecordSchema
>

export const modelImportConflictSchema = z
  .object({
    upstreamModelId: z.string().min(1),
    indices: z.array(z.number().int().min(1)).min(2),
    message: z.string().min(1),
  })
  .strict()

export type ModelImportConflict = z.infer<typeof modelImportConflictSchema>

export const modelImportDiscoverySchema = z
  .object({
    status: z.enum(['ok', 'unavailable']),
    kind: z.string().nullable(),
    message: z.string().nullable(),
  })
  .strict()

export type ModelImportDiscovery = z.infer<typeof modelImportDiscoverySchema>

export const modelImportPreviewSchema = z
  .object({
    format: z.literal(MODEL_TRANSFER_FORMAT),
    version: z.literal(MODEL_TRANSFER_VERSION),
    exportedAt: z.iso.datetime(),
    discovery: modelImportDiscoverySchema,
    counts: modelImportPreviewCountsSchema,
    records: z.array(modelImportPreviewRecordSchema),
    invalidRecords: z.array(modelImportInvalidRecordSchema),
    conflicts: z.array(modelImportConflictSchema),
  })
  .strict()

export type ModelImportPreview = z.infer<typeof modelImportPreviewSchema>

export const modelImportApplyResultSchema = z
  .object({
    created: z.number().int().min(0),
    updated: z.number().int().min(0),
    unchanged: z.number().int().min(0),
    skipped: z.number().int().min(0),
    savedDisabled: z.number().int().min(0),
    total: z.number().int().min(0),
  })
  .strict()

export type ModelImportApplyResult = z.infer<
  typeof modelImportApplyResultSchema
>

export const modelImportRequestSchema = z
  .object({ content: z.string().max(MAX_MODEL_IMPORT_BYTES * 2) })
  .strict()

export const modelImportApplyRequestSchema = z
  .object({
    content: z.string().max(MAX_MODEL_IMPORT_BYTES * 2),
    mode: modelImportModeSchema,
    allowDisabledFallback: z.boolean(),
  })
  .strict()
