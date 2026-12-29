import { numericCreditCost } from '../../lib/models/model-policy'
import { assertModelEntitlement } from '../../lib/pricing/entitlement'
import { hasPremiumAccess, type PlanId } from '../../lib/pricing/plans'
import { AppError } from '../../lib/utils/errors'
import {
  type CatalogDatabase,
  findHistoricalModelLabel,
  getEligibleModel,
  resolveAutoForInference,
} from './model-catalog'

export interface InferenceModelResolution {
  modelId: string
  routerModelId: string
  cost: number
  creditTier: string
  reason?: string
}

export interface ResolveInferenceModelInput {
  modelId: string
  prompt: string
  credits: number
  planId: PlanId
  requireVision?: boolean
  requireFiles?: boolean
  purpose?: 'chat' | 'title'
}

export async function resolveInferenceModel(
  input: ResolveInferenceModelInput,
  database?: CatalogDatabase,
): Promise<InferenceModelResolution> {
  if (input.modelId === 'auto') {
    const resolved = await resolveAutoForInference(
      {
        prompt: input.prompt,
        credits: input.credits,
        requireVision: input.requireVision,
        requireFiles: input.requireFiles,
        purpose: input.purpose,
        premiumAccess: hasPremiumAccess(input.planId),
      },
      database,
    )
    if (!resolved) {
      throw new AppError('Model Auto tidak tersedia', 400, 'ERR-003')
    }
    const resolvedTier =
      resolved.tier === 'basic' ||
      resolved.tier === 'standard' ||
      resolved.tier === 'advanced' ||
      resolved.tier === 'premium'
        ? resolved.tier
        : null
    const resolvedAccess = resolved.tier === 'premium' ? 'premium' : 'standard'
    assertModelEntitlement(input.planId, {
      modelTier: resolvedTier,
      accessClass: resolvedAccess,
      creditTier: resolved.tier,
    })
    return {
      modelId: resolved.id,
      routerModelId: resolved.routerModelId,
      cost: resolved.cost,
      creditTier: resolvedAccess,
      reason: resolved.reason,
    }
  }

  const entry = await getEligibleModel(input.modelId, database)
  if (!entry) {
    const label = await findHistoricalModelLabel(input.modelId, database)
    if (label?.status === 'inactive') {
      throw new AppError('Model dinonaktifkan', 400, 'ERR-MODEL-DISABLED')
    }
    throw new AppError('Model tidak ditemukan', 400, 'ERR-003')
  }

  assertModelEntitlement(input.planId, {
    modelTier: entry.modelTier,
    intelligenceIndex: entry.intelligenceIndex,
    accessClass: entry.accessClass,
    creditTier: entry.creditTier,
    displayName: entry.displayName,
  })

  const cost = numericCreditCost(entry.creditCost)
  if (cost === null) {
    throw new AppError('Model belum dievaluasi', 400, 'ERR-MODEL-UNVERIFIED')
  }

  return {
    modelId: entry.id,
    routerModelId: entry.routerModelId,
    cost,
    creditTier:
      entry.modelTier ??
      (entry.accessClass === 'premium' ? 'premium' : 'standard'),
  }
}

export async function requireVisionCapable(
  modelId: string,
  database?: CatalogDatabase,
): Promise<void> {
  const entry = await getEligibleModel(modelId, database)
  const visionSupported =
    entry !== null &&
    (entry.capabilityStatus
      ? entry.capabilityStatus.vision === 'supported'
      : entry.visionStatus === 'supported' && entry.capabilities.vision)
  if (!visionSupported) {
    throw new AppError('Model tidak mendukung gambar', 400, 'ERR-003')
  }
}
