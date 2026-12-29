import { sql } from 'drizzle-orm'
import { z } from 'zod'
import {
  loadCatalogSnapshot,
  resolveAutoForInference,
} from '../../server/core/model-catalog'
import { db } from '../db/index'
import { modelAliases, modelCatalog, modelSettings } from '../db/schema'
import { accessModeSchema } from './access-classification'
import {
  capabilitiesFromStatus,
  capabilityStatusMapSchema,
  legacyCapabilityStatus,
} from './capabilities'
import {
  catalogCapabilitiesSchema,
  catalogStatusSchema,
  confidenceSchema,
  creditTierSchema,
  evaluationStatusSchema,
  intelligenceBarsValueSchema,
  intelligenceLevelSchema,
  routingProfileSchema,
  visionStatusSchema,
} from './catalog-contract'
import { intelligenceIndexSchema } from './intelligence'
import { providerIconKeySchema, resolveProviderIconKey } from './provider-icons'

const text = z.string().min(1)
const timestamp = z.iso.datetime().nullable()
const model = z.strictObject({
  id: text,
  routerModelId: text,
  displayName: text,
  provider: text,
  vendor: text,
  description: z.string(),
  iconKey: providerIconKeySchema.nullable().optional(),
  intelligenceLevel: intelligenceLevelSchema,
  intelligenceScore: z.number().int().min(0).max(100),
  intelligenceBars: intelligenceBarsValueSchema,
  intelligenceIndex: intelligenceIndexSchema.optional(),
  benchmarkSourceUrl: z.string().nullable().optional(),
  benchmarkVersion: z.string().max(80).nullable().optional(),
  benchmarkVerifiedAt: z.iso.date().nullable().optional(),
  confidence: confidenceSchema,
  lastEvaluated: z.string().nullable(),
  creditCostMin: z.number().int().nonnegative(),
  creditCostMax: z.number().int().nonnegative(),
  creditCostConfigured: z.boolean().optional(),
  creditTier: creditTierSchema,
  accessMode: accessModeSchema.optional(),
  capabilityStatus: capabilityStatusMapSchema.optional(),
  capabilities: catalogCapabilitiesSchema,
  searchAliases: z.array(z.string()),
  contextWindow: z.number().int().nullable(),
  maxOutput: z.number().int().nullable(),
  pricingInput: z.number().nonnegative().nullable(),
  pricingOutput: z.number().nonnegative().nullable(),
  category: text,
  speedClass: text,
  routingProfile: routingProfileSchema,
  routingPriority: z.number().int(),
  isVirtual: z.boolean(),
  evaluationStatus: evaluationStatusSchema,
  evaluationSuiteVersion: z.string().nullable(),
  visionStatus: visionStatusSchema,
  provenance: text,
  observedAt: timestamp,
  status: catalogStatusSchema,
  retiredAt: timestamp,
})

export const modelCatalogBootstrapSchema = z
  .strictObject({
    version: z.literal(1),
    models: z.array(model).min(2).max(1000),
    aliases: z.array(z.strictObject({ alias: text, modelId: text })).max(3000),
  })
  .refine(({ models, aliases }) => {
    const ids = new Set(models.map(({ id }) => id))
    const routes = new Set(models.map(({ routerModelId }) => routerModelId))
    const virtual = models.filter(
      (row) => row.isVirtual || row.routingProfile === 'router',
    )
    const auto = virtual[0]
    return (
      ids.size === models.length &&
      routes.size === models.length &&
      virtual.length === 1 &&
      auto?.id === 'auto' &&
      auto.isVirtual &&
      auto.routingProfile === 'router' &&
      new Set(aliases.map(({ alias }) => alias)).size === aliases.length &&
      aliases.every(
        ({ alias, modelId }) => !ids.has(alias) && ids.has(modelId),
      ) &&
      models.every((row) => row.creditCostMax >= row.creditCostMin)
    )
  }, 'Catalog contains inconsistent model identities, aliases, or credit ranges')

export async function exportModelCatalog(database = db) {
  return database.transaction(async (tx) => {
    await tx.execute(
      sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY`,
    )
    const { rows, aliases } = await loadCatalogSnapshot(tx)
    return modelCatalogBootstrapSchema.parse({
      version: 1,
      models: rows
        .sort((a, b) => a.id.localeCompare(b.id))
        .map(
          ({
            evaluationNotes: _notes,
            evidenceRef: _evidence,
            visionEvidence: _vision,
            disabledReason: _reason,
            ...row
          }) => row,
        ),
      aliases: [...aliases]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([alias, modelId]) => ({ alias, modelId })),
    })
  })
}

export async function bootstrapModelCatalog(input: unknown, database = db) {
  const { models, aliases } = modelCatalogBootstrapSchema.parse(input)
  return database.transaction(async (tx) => {
    await tx.execute(
      sql`LOCK TABLE model_catalog, model_aliases, model_settings IN SHARE ROW EXCLUSIVE MODE`,
    )
    const existing = await tx
      .select({ id: modelCatalog.id })
      .from(modelCatalog)
      .limit(1)
    if (existing.length > 0) return { initialized: false }
    await tx.insert(modelCatalog).values(
      models.map(
        ({ status: _status, retiredAt: _retired, observedAt, ...row }) => {
          const capabilityStatus =
            row.capabilityStatus ??
            legacyCapabilityStatus({
              capabilities: row.capabilities,
              visionStatus: row.visionStatus,
            })
          return {
            ...row,
            iconKey:
              row.iconKey !== undefined
                ? row.iconKey
                : resolveProviderIconKey({
                    vendor: row.vendor,
                    provider: row.provider,
                    routerModelId: row.routerModelId,
                  }),
            intelligenceLevel:
              row.intelligenceLevel === 1 ||
              row.intelligenceLevel === 2 ||
              row.intelligenceLevel === 3 ||
              row.intelligenceLevel === 4
                ? row.intelligenceLevel
                : 1,
            intelligenceBars:
              row.intelligenceBars === 0 ? 1 : (row.intelligenceBars ?? 1),
            intelligenceIndex: row.intelligenceIndex ?? null,
            benchmarkSourceUrl: row.benchmarkSourceUrl ?? null,
            benchmarkVersion: row.benchmarkVersion ?? null,
            benchmarkVerifiedAt: row.benchmarkVerifiedAt ?? null,
            creditCostConfigured:
              row.creditCostConfigured ??
              (row.evaluationStatus === 'legacy' ||
                row.evaluationStatus === 'verified'),
            accessMode:
              row.accessMode ??
              (row.creditTier === 'premium' ? 'premium' : 'standard'),
            capabilityStatus,
            capabilities: capabilitiesFromStatus(capabilityStatus),
            observedAt: observedAt ? new Date(observedAt) : null,
          }
        },
      ),
    )
    if (aliases.length) await tx.insert(modelAliases).values(aliases)
    await tx
      .insert(modelSettings)
      .values(
        models.map(({ id, status, retiredAt }) => ({
          modelId: id,
          status,
          isActive: status === 'active',
          retiredAt: retiredAt ? new Date(retiredAt) : null,
        })),
      )
      .onConflictDoNothing({ target: modelSettings.modelId })
    const current = await loadCatalogSnapshot(tx)
    const auto = current.rows.some(
      (row) =>
        row.id === 'auto' && row.status === 'active' && row.capabilities.text,
    )
    const chat = await resolveAutoForInference({ prompt: 'Halo' }, tx)
    const reasoning = await resolveAutoForInference(
      { prompt: 'Jelaskan mendalam' },
      tx,
    )
    const title = await resolveAutoForInference(
      { prompt: '', purpose: 'title' },
      tx,
    )
    if (!auto || !chat || !reasoning || !title)
      throw new Error(
        'Catalog requires an active Auto Router and eligible chat/title models',
      )
    return { initialized: true }
  })
}
