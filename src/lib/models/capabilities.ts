import { z } from 'zod'

export const CAPABILITY_STATUSES = [
  'supported',
  'unsupported',
  'unknown',
] as const
export const capabilityStatusSchema = z.enum(CAPABILITY_STATUSES)
export type CapabilityStatus = (typeof CAPABILITY_STATUSES)[number]

export const CONFIGURABLE_CAPABILITY_KEYS = [
  'text',
  'vision',
  'reasoning',
  'tools',
  'structuredOutput',
] as const
export type ConfigurableCapabilityKey =
  (typeof CONFIGURABLE_CAPABILITY_KEYS)[number]

export const CAPABILITY_STATUS_KEYS = [
  ...CONFIGURABLE_CAPABILITY_KEYS,
  'files',
] as const
export type CapabilityStatusKey = (typeof CAPABILITY_STATUS_KEYS)[number]

export type CapabilityStatusMap = Record<CapabilityStatusKey, CapabilityStatus>

export const capabilityStatusMapSchema = z
  .object({
    text: capabilityStatusSchema,
    vision: capabilityStatusSchema,
    reasoning: capabilityStatusSchema,
    tools: capabilityStatusSchema,
    structuredOutput: capabilityStatusSchema,
    files: capabilityStatusSchema,
  })
  .strict()

export const capabilityConfigurationSchema = z
  .object({
    text: capabilityStatusSchema.optional(),
    vision: capabilityStatusSchema.optional(),
    reasoning: capabilityStatusSchema.optional(),
    tools: capabilityStatusSchema.optional(),
    structuredOutput: capabilityStatusSchema.optional(),
    files: capabilityStatusSchema.optional(),
  })
  .strict()

export type CapabilityConfiguration = z.infer<
  typeof capabilityConfigurationSchema
>

export interface CatalogCapabilities {
  text: boolean
  vision: boolean
  files: boolean
  tools: boolean
  reasoning: boolean
  structuredOutput: boolean
}

export const catalogCapabilitiesSchema = z
  .object({
    text: z.boolean(),
    vision: z.boolean(),
    files: z.boolean(),
    tools: z.boolean(),
    reasoning: z.boolean(),
    structuredOutput: z.boolean(),
  })
  .strict()

export function defaultCapabilityStatus(): CapabilityStatusMap {
  return {
    text: 'supported',
    vision: 'unknown',
    reasoning: 'unknown',
    tools: 'unknown',
    structuredOutput: 'unknown',
    files: 'unknown',
  }
}

export function legacyCapabilityStatus(input: {
  capabilities: CatalogCapabilities
  visionStatus?: string | null
}): CapabilityStatusMap {
  const visionSupported =
    input.visionStatus === 'supported' && input.capabilities.vision
  const visionUnknown =
    !visionSupported &&
    input.capabilities.vision &&
    (input.visionStatus === 'unverified' ||
      input.visionStatus === 'not-tested' ||
      input.visionStatus === 'inconclusive')
  return {
    text: input.capabilities.text ? 'supported' : 'unsupported',
    vision: visionSupported
      ? 'supported'
      : visionUnknown
        ? 'unknown'
        : 'unsupported',
    reasoning: input.capabilities.reasoning ? 'supported' : 'unsupported',
    tools: input.capabilities.tools ? 'supported' : 'unsupported',
    structuredOutput: input.capabilities.structuredOutput
      ? 'supported'
      : 'unsupported',
    files: input.capabilities.files ? 'supported' : 'unsupported',
  }
}

export function mergeCapabilityStatus(
  base: CapabilityStatusMap,
  patch: CapabilityConfiguration | undefined,
): CapabilityStatusMap {
  if (!patch) return { ...base }
  return {
    text: patch.text ?? base.text,
    vision: patch.vision ?? base.vision,
    reasoning: patch.reasoning ?? base.reasoning,
    tools: patch.tools ?? base.tools,
    structuredOutput: patch.structuredOutput ?? base.structuredOutput,
    files: patch.files ?? base.files,
  }
}

export function capabilitiesFromStatus(
  status: CapabilityStatusMap,
): CatalogCapabilities {
  return {
    text: status.text === 'supported',
    vision: status.vision === 'supported',
    files: status.files === 'supported',
    tools: status.tools === 'supported',
    reasoning: status.reasoning === 'supported',
    structuredOutput: status.structuredOutput === 'supported',
  }
}

export function capabilityStatusFromRecord(
  value: unknown,
): CapabilityStatusMap | null {
  const parsed = capabilityStatusMapSchema.safeParse(value)
  return parsed.success ? parsed.data : null
}
