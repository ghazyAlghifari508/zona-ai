import { z } from 'zod'
import { accessModeSchema } from './access-classification'
import { capabilityConfigurationSchema } from './capabilities'
import { intelligenceIndexSchema } from './intelligence'
import { providerIconKeySchema } from './provider-icons'

export const RESERVED_MODEL_ID = 'auto'

export const adminModelIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:/-]*$/, 'ID model tidak valid')
  .refine((value) => value.toLowerCase() !== RESERVED_MODEL_ID, {
    message: 'Auto adalah router virtual dan tidak dapat diimpor',
  })
  .refine((value) => !value.includes('://'), {
    message: 'ID model bukan URL',
  })

export const MAX_MODEL_ID_LENGTH = 200
export const MAX_CREDIT_COST = 1_000_000
export const MAX_BENCHMARK_URL_LENGTH = 500

export const modelCreditCostSchema = z
  .number()
  .int()
  .min(0)
  .max(MAX_CREDIT_COST)

function isSafeMetadataUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      !url.username &&
      !url.password
    )
  } catch {
    return false
  }
}

export const benchmarkUrlSchema = z
  .string()
  .trim()
  .max(MAX_BENCHMARK_URL_LENGTH)
  .url('URL benchmark tidak valid')
  .refine(
    isSafeMetadataUrl,
    'URL benchmark harus HTTP atau HTTPS tanpa kredensial',
  )

export const benchmarkInputSchema = z
  .object({
    sourceUrl: benchmarkUrlSchema.nullable().optional(),
    version: z.string().trim().max(80).nullable().optional(),
    verifiedAt: z.iso.date().nullable().optional(),
  })
  .strict()

export type BenchmarkInput = z.infer<typeof benchmarkInputSchema>

const editableMetadata = {
  displayName: z.string().trim().min(1).max(120),
  vendor: z.string().trim().min(1).max(80),
  provider: z.string().trim().min(1).max(80),
  description: z.string().trim().max(500),
  searchAliases: z.array(z.string().trim().min(1).max(80)).max(30),
}

const canonicalConfigurationFields = {
  iconKey: providerIconKeySchema.nullable().optional(),
  intelligenceIndex: intelligenceIndexSchema.optional(),
  benchmark: benchmarkInputSchema.optional(),
  accessMode: accessModeSchema.optional(),
  capabilities: capabilityConfigurationSchema.optional(),
  creditCost: modelCreditCostSchema.optional(),
  isActive: z.boolean().optional(),
  contextWindow: z
    .number()
    .int()
    .positive()
    .max(100_000_000)
    .nullable()
    .optional(),
  maxOutput: z.number().int().positive().max(100_000_000).nullable().optional(),
  routingPriority: z.number().int().min(-10_000).max(10_000).optional(),
  routingProfile: z
    .enum(['lightweight', 'coding', 'reasoning', 'general', 'router'])
    .optional(),
}

export const createAdminModelInputSchema = z
  .object({
    modelId: adminModelIdSchema,
    displayName: editableMetadata.displayName,
    vendor: editableMetadata.vendor,
    provider: editableMetadata.provider,
    description: editableMetadata.description.default(''),
    searchAliases: editableMetadata.searchAliases.default([]),
    ...canonicalConfigurationFields,
    reimport: z.boolean().optional(),
  })
  .strict()

export type CreateAdminModelInput = z.infer<typeof createAdminModelInputSchema>

export const updateAdminModelInputSchema = z
  .object({
    modelId: adminModelIdSchema,
    displayName: editableMetadata.displayName.optional(),
    vendor: editableMetadata.vendor.optional(),
    provider: editableMetadata.provider.optional(),
    description: editableMetadata.description.optional(),
    searchAliases: editableMetadata.searchAliases.optional(),
    ...canonicalConfigurationFields,
  })
  .strict()

export type UpdateAdminModelInput = z.infer<typeof updateAdminModelInputSchema>

export const retireAdminModelInputSchema = z
  .object({ modelId: adminModelIdSchema })
  .strict()

export const evaluationRunSchema = z
  .string()
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/)

export const publishAdminModelInputSchema = z
  .object({
    modelId: adminModelIdSchema,
    run: evaluationRunSchema,
  })
  .strict()

export type PublishAdminModelInput = z.infer<
  typeof publishAdminModelInputSchema
>
