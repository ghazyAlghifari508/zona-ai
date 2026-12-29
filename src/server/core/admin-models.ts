import {
  and,
  asc,
  count,
  eq,
  gt,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  or,
  sql,
} from 'drizzle-orm'
import { z } from 'zod'
import {
  type AuditLogValue,
  createAuditMetadata,
  sanitizeAuditText,
} from '../../lib/admin/audit-metadata'
import {
  type AdminModelListItem,
  type AdminModelListResponse,
  adminModelListResponseSchema,
  type ListAdminModelsInput,
  listAdminModelsSchema,
} from '../../lib/admin/model-list-contract'
import { requireAdminSession } from '../../lib/auth/admin-guard'
import type { AuthSession } from '../../lib/auth/session'
import { db } from '../../lib/db/index'
import {
  auditLogs,
  modelAliases,
  modelCatalog,
  modelSettings,
} from '../../lib/db/schema'
import {
  type ModelActivationConfig,
  modelActivationBlockers,
} from '../../lib/models/activation'
import {
  adminModelIdSchema,
  type BenchmarkInput,
  type CreateAdminModelInput,
  createAdminModelInputSchema,
  type PublishAdminModelInput,
  publishAdminModelInputSchema,
  RESERVED_MODEL_ID,
  type UpdateAdminModelInput,
  updateAdminModelInputSchema,
} from '../../lib/models/admin-model-input'
import {
  type CapabilityStatusMap,
  capabilitiesFromStatus,
  capabilityStatusFromRecord,
  defaultCapabilityStatus,
  legacyCapabilityStatus,
  mergeCapabilityStatus,
} from '../../lib/models/capabilities'
import {
  type CatalogHistoryLabelDto,
  catalogStatusSchema,
  toCatalogEntryDto,
} from '../../lib/models/catalog-contract'
import {
  creditTierForModelTier,
  MODEL_TIER_THRESHOLDS,
  type ModelTier,
  modelTierPolicyForIndex,
  numericCreditCost,
  resolveModelPolicy,
} from '../../lib/models/model-policy'
import {
  type ConnectionProbe,
  discoverGatewayModels,
  getGatewayProbeConfig,
  probeModelConnection,
} from '../../lib/models/model-probe'
import { planP3Cutover } from '../../lib/models/p3-cutover'
import { loadEvaluation } from '../../lib/models/p3-evidence.server'
import { inspectP3Scope, p3Manifest } from '../../lib/models/p3-manifest'
import { resolveProviderIconKey } from '../../lib/models/provider-icons'
import { checkRateLimit } from '../../lib/security/rate-limit'
import { AppError } from '../../lib/utils/errors'
import {
  findHistoricalModelLabel,
  invalidateCatalogCache,
  loadCatalogSnapshot,
  normalizeCatalogRow,
} from './model-catalog'
import {
  evaluateModelDiscovery,
  MODEL_DISCOVERY_MESSAGES,
  type ModelDiscoveryDeps,
  type ModelDiscoveryOutcome,
} from './model-discovery'

if (typeof window !== 'undefined') {
  throw new Error('src/server/core/admin-models.ts is server-only')
}

type CatalogRow = typeof modelCatalog.$inferSelect
type SettingRow = typeof modelSettings.$inferSelect

type AdminMutationResult = {
  success: true
  modelId: string
  status: string
  evaluationStatus: string
}

interface ModelRecord {
  row: CatalogRow
  setting: SettingRow | null
  label: CatalogHistoryLabelDto
}

const MODEL_CONFIG_FIELDS = {
  intelligenceLevel: 1,
  intelligenceScore: 0,
  intelligenceBars: 1,
  confidence: 'low',
  creditCostMin: 0,
  creditCostMax: 0,
  creditCostConfigured: false,
  creditTier: 'adaptive',
  accessMode: 'auto',
  category: 'general',
  speedClass: 'unknown',
  routingProfile: 'general',
  routingPriority: 0,
  isVirtual: false,
  evaluationStatus: 'pending',
  visionStatus: 'not-tested',
  provenance: 'admin-config',
} as const

function rowPolicy(
  row: Pick<
    CatalogRow,
    | 'intelligenceIndex'
    | 'accessMode'
    | 'creditCostConfigured'
    | 'creditCostMin'
    | 'creditCostMax'
    | 'creditTier'
  >,
) {
  return resolveModelPolicy({
    intelligenceIndex: row.intelligenceIndex,
    accessMode: row.accessMode,
    creditCostConfigured: row.creditCostConfigured,
    creditCostMin: row.creditCostMin,
    creditCostMax: row.creditCostMax,
    creditTier: row.creditTier,
  })
}

function policyColumns(policy: ReturnType<typeof modelTierPolicyForIndex>) {
  if (!policy) {
    return {
      intelligenceLevel: 1,
      intelligenceBars: 1,
      creditCostMin: 0,
      creditCostMax: 0,
      creditCostConfigured: false,
      creditTier: 'adaptive' as const,
      accessMode: 'auto' as const,
    }
  }
  return {
    intelligenceLevel: policy.bars,
    intelligenceBars: policy.bars,
    creditCostMin: policy.creditCost,
    creditCostMax: policy.creditCost,
    creditCostConfigured: true,
    creditTier: creditTierForModelTier(policy.id),
    accessMode: (policy.premiumOnly ? 'premium' : 'standard') as
      | 'premium'
      | 'standard',
  }
}

function isLegacyActiveRow(row: CatalogRow): boolean {
  return row.intelligenceIndex === null && rowPolicy(row).legacy
}

function modelAuditMetadata(
  session: AuthSession,
  target: { id: string; displayName: string },
  details: Record<string, AuditLogValue>,
) {
  return createAuditMetadata({
    actor: {
      id: session.user.id,
      displayName: session.user.name ?? session.user.email,
    },
    target,
    details,
  })
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === '23505'
  )
}

function capabilityStatusOfRow(
  row: Pick<CatalogRow, 'capabilities' | 'capabilityStatus' | 'visionStatus'>,
): CapabilityStatusMap {
  return (
    capabilityStatusFromRecord(row.capabilityStatus) ??
    legacyCapabilityStatus({
      capabilities: row.capabilities,
      visionStatus: row.visionStatus,
    })
  )
}

function assertModelActivatable(input: ModelActivationConfig): void {
  const blockers = modelActivationBlockers(input)
  if (blockers.length > 0) {
    throw new AppError(
      `Model belum dapat diaktifkan: ${blockers.join(' ')}`,
      400,
      'ERR-MODEL-CONFIG',
    )
  }
}

function discoveryFailureError(
  outcome: ModelDiscoveryOutcome,
  modelId: string,
): AppError {
  const message = MODEL_DISCOVERY_MESSAGES[outcome]
  switch (outcome) {
    case 'not_found':
      return new AppError(message, 422, 'ERR-MODEL-NOT-FOUND')
    case 'invalid_model_id':
      return new AppError(message, 400, 'ERR-MODEL-INVALID-ID')
    case 'auth_failure':
      return new AppError(message, 502, 'ERR-MODEL-DISCOVERY-AUTH')
    case 'timeout':
      return new AppError(message, 504, 'ERR-MODEL-DISCOVERY-TIMEOUT')
    case 'invalid_response':
      return new AppError(message, 502, 'ERR-MODEL-DISCOVERY-RESPONSE')
    case 'connection_unavailable':
    case 'discovery_unavailable':
      return new AppError(message, 503, 'ERR-MODEL-DISCOVERY-UNAVAILABLE')
    case 'already_registered':
      return new AppError(message, 409, 'ERR-MODEL-DUPLICATE')
    case 'found':
      return new AppError(
        `Model ${modelId} ditemukan di 9Router.`,
        409,
        'ERR-MODEL-DUPLICATE',
      )
  }
}

async function findModelRecord(
  modelId: string,
  database: typeof db = db,
): Promise<ModelRecord | null> {
  const label = await findHistoricalModelLabel(modelId)
  if (!label) {
    const [exact] = await database
      .select()
      .from(modelCatalog)
      .where(
        or(
          eq(modelCatalog.routerModelId, modelId),
          eq(modelCatalog.id, modelId),
        ),
      )
      .limit(1)
    if (!exact) return null
    const [setting] = await database
      .select()
      .from(modelSettings)
      .where(eq(modelSettings.modelId, exact.id))
      .limit(1)
    return {
      row: exact,
      setting: setting ?? null,
      label: {
        id: exact.id,
        displayName: exact.displayName,
        routerModelId: exact.routerModelId,
        status: catalogStatusSchema.parse(setting?.status ?? 'active'),
      },
    }
  }
  const [row] = await database
    .select()
    .from(modelCatalog)
    .where(eq(modelCatalog.id, label.id))
    .limit(1)
  if (!row) return null
  const [setting] = await database
    .select()
    .from(modelSettings)
    .where(eq(modelSettings.modelId, label.id))
    .limit(1)
  return { row, setting: setting ?? null, label }
}

function benchmarkValues(input: BenchmarkInput | undefined): {
  sourceUrl: string | null
  version: string | null
  verifiedAt: string | null
} {
  return {
    sourceUrl: input?.sourceUrl ?? null,
    version: input?.version ?? null,
    verifiedAt: input?.verifiedAt ?? null,
  }
}

function mergedBenchmark(
  row: CatalogRow,
  input: BenchmarkInput | undefined,
): {
  sourceUrl: string | null
  version: string | null
  verifiedAt: string | null
} {
  if (!input) {
    return {
      sourceUrl: row.benchmarkSourceUrl,
      version: row.benchmarkVersion,
      verifiedAt: row.benchmarkVerifiedAt,
    }
  }
  return {
    sourceUrl:
      input.sourceUrl !== undefined ? input.sourceUrl : row.benchmarkSourceUrl,
    version: input.version !== undefined ? input.version : row.benchmarkVersion,
    verifiedAt:
      input.verifiedAt !== undefined
        ? input.verifiedAt
        : row.benchmarkVerifiedAt,
  }
}

function auditConfig(input: {
  displayName: string
  vendor: string
  provider: string
  description: string
  iconKey: string | null
  intelligenceIndex: number | null
  modelTier: ModelTier | null
  capabilityStatus: CapabilityStatusMap
  creditCost: number | null
  benchmarkSourceUrl: string | null
  benchmarkVersion: string | null
  benchmarkVerifiedAt: string | null
}): Record<string, AuditLogValue> {
  return {
    displayName: input.displayName,
    vendor: input.vendor,
    provider: input.provider,
    description: input.description,
    iconKey: input.iconKey,
    intelligenceIndex: input.intelligenceIndex,
    modelTier: input.modelTier,
    capabilityStatus: input.capabilityStatus,
    creditCost: input.creditCost,
    benchmarkSourceUrl: input.benchmarkSourceUrl,
    benchmarkVersion: input.benchmarkVersion,
    benchmarkVerifiedAt: input.benchmarkVerifiedAt,
  }
}

function auditRowConfig(row: CatalogRow): Record<string, AuditLogValue> {
  const policy = rowPolicy(row)
  return auditConfig({
    displayName: row.displayName,
    vendor: row.vendor,
    provider: row.provider,
    description: row.description,
    iconKey: row.iconKey,
    intelligenceIndex: row.intelligenceIndex,
    modelTier: policy.tier,
    capabilityStatus: capabilityStatusOfRow(row),
    creditCost: numericCreditCost(policy.creditCost),
    benchmarkSourceUrl: row.benchmarkSourceUrl,
    benchmarkVersion: row.benchmarkVersion,
    benchmarkVerifiedAt: row.benchmarkVerifiedAt,
  })
}

export async function stageP3CatalogCore(
  request: Request,
  injectedDeps?: ModelDiscoveryDeps,
) {
  await requireAdminSession(request)
  const { rows } = await loadCatalogSnapshot()
  const discovery = injectedDeps?.fetchCatalog
    ? await injectedDeps
        .fetchCatalog()
        .then((result) => (result.ok ? result.models : []))
    : await discoverGatewayModels().catch(() => [])
  const discoveryDeps: ModelDiscoveryDeps = {
    fetchCatalog: async () => ({
      ok: true,
      models: discovery,
      httpStatus: 200,
    }),
    lookupExisting: async () => null,
  }
  for (const entry of p3Manifest.added) {
    if (rows.some((row) => row.routerModelId === entry.routerModelId)) continue
    const metadata = discovery.find((row) => row.id === entry.routerModelId)
    const provider = entry.routerModelId.split('/')[0]
    await importAdminModelCore({
      request,
      deps: discoveryDeps,
      input: {
        modelId: entry.routerModelId,
        displayName: metadata?.label ?? entry.suggestedLabel,
        vendor: 'Unknown',
        provider,
        description: '',
        searchAliases: [],
        iconKey: resolveProviderIconKey({
          provider,
          routerModelId: entry.routerModelId,
        }),
        contextWindow: metadata?.contextWindow ?? null,
        maxOutput: metadata?.maxOutput ?? null,
        isActive: false,
        capabilities: {
          text: 'supported',
          vision: 'unknown',
          reasoning: 'unknown',
          tools: 'unknown',
          structuredOutput: 'unknown',
        },
      },
    })
  }
  const snapshot = await loadCatalogSnapshot()
  const retiring = new Set(p3Manifest.retire.map((row) => row.routerModelId))
  return inspectP3Scope(
    snapshot.rows.filter(
      (row) => row.status !== 'retired' && !retiring.has(row.routerModelId),
    ),
  )
}

export async function cutoverP3CatalogCore(request: Request, version: unknown) {
  const session = await requireAdminSession(request)
  z.literal(p3Manifest.version).parse(version)
  const now = new Date()
  const result = await db.transaction(
    async (tx) => {
      const { retire } = planP3Cutover((await loadCatalogSnapshot(tx)).rows)
      for (const row of retire) {
        const fields = {
          isActive: false,
          status: 'retired',
          retiredAt: now,
          updatedBy: session.user.id,
          updatedAt: now,
        }
        await tx
          .update(modelCatalog)
          .set({ updatedAt: now })
          .where(eq(modelCatalog.id, row.id))
        await tx
          .insert(modelSettings)
          .values({ modelId: row.id, ...fields })
          .onConflictDoUpdate({ target: modelSettings.modelId, set: fields })
        await tx.insert(auditLogs).values({
          adminId: session.user.id,
          adminEmail: session.user.email,
          action: 'model.delete',
          targetType: 'model',
          targetId: row.id,
          metadata: modelAuditMetadata(
            session,
            { id: row.id, displayName: row.displayName },
            {
              modelId: row.routerModelId,
              manifest: p3Manifest.version,
              previousStatus: row.status,
              status: 'retired',
            },
          ),
          createdAt: now,
        })
      }
      const post = (await loadCatalogSnapshot(tx)).rows.filter(
        (row) => row.status !== 'retired',
      )
      const scope = inspectP3Scope(post)
      if (
        [scope.missing, scope.drift, scope.conflicts].some((ids) => ids.length)
      )
        throw new Error('Unexpected catalog after retirement')
      return {
        retired: retire.map((row) => row.id),
        final: post.map((row) => row.id),
      }
    },
    { isolationLevel: 'serializable' },
  )
  invalidateCatalogCache()
  return result
}

export async function getModelSettingsCore({
  request,
}: {
  request: Request
}): Promise<Array<typeof modelSettings.$inferSelect>> {
  await requireAdminSession(request)
  return db.select().from(modelSettings)
}

function escapeLikeTerm(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&')
}

function buildModelSearchCondition(search: string) {
  const pattern = `%${escapeLikeTerm(search)}%`
  return or(
    ilike(modelCatalog.displayName, pattern),
    ilike(modelCatalog.id, pattern),
    ilike(modelCatalog.routerModelId, pattern),
    ilike(modelCatalog.provider, pattern),
    ilike(modelCatalog.vendor, pattern),
    sql`${modelCatalog.searchAliases}::text ilike ${pattern}`,
    sql`exists (select 1 from ${modelAliases} where ${modelAliases.modelId} = ${modelCatalog.id} and ${modelAliases.alias} ilike ${pattern})`,
  )
}

function buildTierCondition(tier: ModelTier) {
  const index = modelCatalog.intelligenceIndex
  const { basicMaxExclusive, standardMaxExclusive, advancedMaxInclusive } =
    MODEL_TIER_THRESHOLDS
  if (tier === 'basic') {
    return and(isNotNull(index), lt(index, basicMaxExclusive))
  }
  if (tier === 'standard') {
    return and(gte(index, basicMaxExclusive), lt(index, standardMaxExclusive))
  }
  if (tier === 'advanced') {
    return and(
      gte(index, standardMaxExclusive),
      lte(index, advancedMaxInclusive),
    )
  }
  return gt(index, advancedMaxInclusive)
}

export async function getAdminModelCore({
  request,
  modelId,
}: {
  request: Request
  modelId: string
}): Promise<AdminModelListItem | null> {
  await requireAdminSession(request)
  const parsed = z.string().trim().min(1).max(200).parse(modelId)
  const existing = await findModelRecord(parsed)
  if (!existing) return null
  const aliases = await db
    .select({ alias: modelAliases.alias })
    .from(modelAliases)
    .where(eq(modelAliases.modelId, existing.row.id))
  const dto = toCatalogEntryDto(
    normalizeCatalogRow(
      existing.row,
      catalogStatusSchema.parse(existing.label.status),
      existing.setting?.disabledReason ?? null,
    ),
    aliases.map((row) => row.alias),
  )
  return {
    ...dto,
    lastCheckedAt: existing.setting?.lastCheckedAt?.toISOString() ?? null,
  }
}

export async function listAdminModelsCore({
  request,
  ...input
}: {
  request: Request
} & Partial<ListAdminModelsInput>): Promise<AdminModelListResponse> {
  await requireAdminSession(request)
  const {
    page: requestedPage,
    pageSize,
    search,
    provider,
    status,
    tier,
  } = listAdminModelsSchema.parse(input)

  const activeFilter = or(
    isNull(modelSettings.status),
    ne(modelSettings.status, 'retired'),
  )
  const filters = [activeFilter]
  if (search) filters.push(buildModelSearchCondition(search))
  if (provider) {
    filters.push(
      or(
        eq(modelCatalog.provider, provider),
        eq(modelCatalog.vendor, provider),
      ),
    )
  }
  if (status) filters.push(eq(modelSettings.status, status))
  if (tier) filters.push(buildTierCondition(tier))
  const where = and(...filters)

  const [countRows, providerRows] = await Promise.all([
    db
      .select({ value: count() })
      .from(modelCatalog)
      .leftJoin(modelSettings, eq(modelSettings.modelId, modelCatalog.id))
      .where(where),
    db
      .selectDistinct({
        provider: modelCatalog.provider,
        vendor: modelCatalog.vendor,
      })
      .from(modelCatalog)
      .leftJoin(modelSettings, eq(modelSettings.modelId, modelCatalog.id))
      .where(activeFilter),
  ])

  const total = Number(countRows[0]?.value ?? 0)
  const totalPages = total > 0 ? Math.ceil(total / pageSize) : 0
  const page =
    totalPages === 0 ? 1 : Math.min(Math.max(1, requestedPage), totalPages)
  const offset = (page - 1) * pageSize

  const rows = await db
    .select({
      row: modelCatalog,
      status: modelSettings.status,
      disabledReason: modelSettings.disabledReason,
      lastCheckedAt: modelSettings.lastCheckedAt,
    })
    .from(modelCatalog)
    .leftJoin(modelSettings, eq(modelSettings.modelId, modelCatalog.id))
    .where(where)
    .orderBy(asc(modelCatalog.displayName), asc(modelCatalog.id))
    .limit(pageSize)
    .offset(offset)

  const pageIds = rows.map((row) => row.row.id)
  const aliasRows =
    pageIds.length > 0
      ? await db
          .select({ alias: modelAliases.alias, modelId: modelAliases.modelId })
          .from(modelAliases)
          .where(inArray(modelAliases.modelId, pageIds))
      : []
  const aliasesByModel = new Map<string, string[]>()
  for (const alias of aliasRows) {
    const current = aliasesByModel.get(alias.modelId) ?? []
    current.push(alias.alias)
    aliasesByModel.set(alias.modelId, current)
  }

  const items = rows.map((entry) => ({
    ...toCatalogEntryDto(
      normalizeCatalogRow(
        entry.row,
        catalogStatusSchema.parse(entry.status ?? 'active'),
        entry.disabledReason,
      ),
      aliasesByModel.get(entry.row.id) ?? [],
    ),
    lastCheckedAt: entry.lastCheckedAt?.toISOString() ?? null,
  }))

  return adminModelListResponseSchema.parse({
    items,
    pagination: {
      page,
      pageSize,
      total,
      totalPages,
      start: total === 0 ? 0 : offset + 1,
      end: total === 0 ? 0 : Math.min(offset + pageSize, total),
    },
    providers: Array.from(
      new Set(providerRows.map((row) => row.vendor || row.provider)),
    ).sort((a, b) => a.localeCompare(b)),
  })
}

export async function importAdminModelCore({
  request,
  input,
  deps,
}: {
  request: Request
  input: CreateAdminModelInput
  deps?: ModelDiscoveryDeps
}): Promise<AdminMutationResult> {
  const session = await requireAdminSession(request)
  const data = createAdminModelInputSchema.parse(input)
  const modelId = data.modelId

  const existing = await findModelRecord(modelId)
  if (existing && existing.label.routerModelId !== modelId) {
    throw new AppError(
      'Route model sudah terdaftar',
      409,
      'ERR-MODEL-DUPLICATE',
    )
  }
  const existingStatus = existing?.setting?.status ?? existing?.label.status
  if (existing && existingStatus !== 'retired' && !data.reimport) {
    throw new AppError(
      'Route model sudah terdaftar',
      409,
      'ERR-MODEL-DUPLICATE',
    )
  }

  const discovery = await evaluateModelDiscovery(modelId, {
    ...deps,
    lookupExisting: async () => null,
  })
  if (discovery.outcome !== 'found') {
    throw discoveryFailureError(discovery.outcome, modelId)
  }
  const suggestion = discovery.suggestion

  const capabilityStatus = mergeCapabilityStatus(
    defaultCapabilityStatus(),
    data.capabilities,
  )
  const capabilities = capabilitiesFromStatus(capabilityStatus)
  const intelligenceIndex = data.intelligenceIndex ?? null
  const benchmark = benchmarkValues(data.benchmark)
  const policy = modelTierPolicyForIndex(intelligenceIndex)
  const derivedColumns = policyColumns(policy)
  const blockers = modelActivationBlockers({
    capabilityStatus,
    intelligenceIndex,
  })
  if (data.isActive === true) {
    assertModelActivatable({ capabilityStatus, intelligenceIndex })
  }
  const active =
    data.isActive === undefined ? blockers.length === 0 : data.isActive

  const config = {
    displayName: data.displayName,
    vendor: data.vendor,
    provider: data.provider,
    description: data.description,
    iconKey:
      data.iconKey !== undefined ? data.iconKey : (suggestion?.iconKey ?? null),
    intelligenceIndex,
    benchmarkSourceUrl: benchmark.sourceUrl,
    benchmarkVersion: benchmark.version,
    benchmarkVerifiedAt: benchmark.verifiedAt,
    ...derivedColumns,
    capabilityStatus,
    capabilities,
    searchAliases: data.searchAliases,
    contextWindow:
      data.contextWindow !== undefined
        ? data.contextWindow
        : (suggestion?.contextWindow ?? null),
    maxOutput:
      data.maxOutput !== undefined
        ? data.maxOutput
        : (suggestion?.maxOutput ?? null),
    routingPriority: data.routingPriority ?? 0,
    routingProfile: data.routingProfile ?? 'general',
    evaluationStatus: 'pending',
    provenance: 'admin-config',
  } as const

  const now = new Date()
  try {
    await db.transaction(async (tx) => {
      let targetId: string
      if (existing) {
        targetId = existing.row.id
        await tx
          .update(modelCatalog)
          .set({ ...config, updatedAt: now })
          .where(eq(modelCatalog.id, targetId))
      } else {
        targetId = modelId
        await tx.insert(modelCatalog).values({
          id: modelId,
          routerModelId: modelId,
          ...MODEL_CONFIG_FIELDS,
          ...config,
          createdAt: now,
          updatedAt: now,
        })
      }

      await tx
        .insert(modelSettings)
        .values({
          modelId: targetId,
          isActive: active,
          status: active ? 'active' : 'inactive',
          disabledReason: null,
          updatedBy: session.user.id,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: modelSettings.modelId,
          set: {
            isActive: active,
            status: active ? 'active' : 'inactive',
            disabledReason: null,
            retiredAt: null,
            updatedBy: session.user.id,
            updatedAt: now,
          },
        })

      await tx.insert(auditLogs).values({
        adminId: session.user.id,
        adminEmail: session.user.email,
        action: 'model.create',
        targetId,
        targetType: 'model',
        metadata: modelAuditMetadata(
          session,
          { id: targetId, displayName: data.displayName },
          {
            modelId,
            reimport: existing !== undefined,
            evaluationStatus: 'pending',
            status: active ? 'active' : 'inactive',
            config: auditConfig({
              displayName: config.displayName,
              vendor: config.vendor,
              provider: config.provider,
              description: config.description,
              iconKey: config.iconKey,
              intelligenceIndex,
              modelTier: policy?.id ?? null,
              capabilityStatus,
              creditCost: policy?.creditCost ?? null,
              benchmarkSourceUrl: benchmark.sourceUrl,
              benchmarkVersion: benchmark.version,
              benchmarkVerifiedAt: benchmark.verifiedAt,
            }),
          },
        ),
        createdAt: now,
      })
    })
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new AppError(
        'Route model sudah terdaftar',
        409,
        'ERR-MODEL-DUPLICATE',
      )
    }
    throw error
  }

  invalidateCatalogCache()
  return {
    success: true,
    modelId,
    status: active ? 'active' : 'inactive',
    evaluationStatus: 'pending',
  }
}

export async function updateAdminModelCore({
  request,
  input,
}: {
  request: Request
  input: UpdateAdminModelInput
}): Promise<AdminMutationResult> {
  const session = await requireAdminSession(request)
  const data = updateAdminModelInputSchema.parse(input)

  const existing = await findModelRecord(data.modelId)
  if (!existing || existing.label.status === 'retired') {
    throw new AppError('Model tidak ditemukan', 404, 'ERR-003')
  }
  const row = existing.row
  const before = auditRowConfig(row)

  const nextCapabilityStatus = mergeCapabilityStatus(
    capabilityStatusOfRow(row),
    data.capabilities,
  )
  const nextIntelligenceIndex =
    data.intelligenceIndex !== undefined
      ? data.intelligenceIndex
      : row.intelligenceIndex
  const nextBenchmark = mergedBenchmark(row, data.benchmark)
  const nextPolicy = modelTierPolicyForIndex(nextIntelligenceIndex)
  const existingActive =
    existing.setting?.status === 'active' || existing.label.status === 'active'
  const legacyActiveMissingIndex =
    existingActive && isLegacyActiveRow(row) && nextIntelligenceIndex === null
  const nextActive =
    data.isActive !== undefined ? data.isActive : existingActive

  if (nextActive) {
    assertModelActivatable({
      capabilityStatus: nextCapabilityStatus,
      intelligenceIndex: nextIntelligenceIndex,
      allowLegacyMissingIndex: legacyActiveMissingIndex,
    })
  }

  const derivedColumns = nextPolicy
    ? policyColumns(nextPolicy)
    : legacyActiveMissingIndex
      ? {
          intelligenceLevel: row.intelligenceLevel,
          intelligenceBars: row.intelligenceBars,
          creditCostMin: row.creditCostMin,
          creditCostMax: row.creditCostMax,
          creditCostConfigured: row.creditCostConfigured,
          creditTier: row.creditTier,
          accessMode: row.accessMode,
        }
      : policyColumns(null)

  const next = {
    displayName: data.displayName ?? row.displayName,
    vendor: data.vendor ?? row.vendor,
    provider: data.provider ?? row.provider,
    description: data.description ?? row.description,
    iconKey: data.iconKey !== undefined ? data.iconKey : row.iconKey,
    intelligenceIndex: nextIntelligenceIndex,
    benchmarkSourceUrl: nextBenchmark.sourceUrl,
    benchmarkVersion: nextBenchmark.version,
    benchmarkVerifiedAt: nextBenchmark.verifiedAt,
    ...derivedColumns,
    capabilityStatus: nextCapabilityStatus,
    capabilities: capabilitiesFromStatus(nextCapabilityStatus),
    searchAliases: data.searchAliases ?? row.searchAliases,
    contextWindow:
      data.contextWindow !== undefined ? data.contextWindow : row.contextWindow,
    maxOutput: data.maxOutput !== undefined ? data.maxOutput : row.maxOutput,
    routingPriority: data.routingPriority ?? row.routingPriority,
    routingProfile: data.routingProfile ?? row.routingProfile,
  }

  const now = new Date()
  await db.transaction(async (tx) => {
    await tx
      .update(modelCatalog)
      .set({ ...next, updatedAt: now })
      .where(eq(modelCatalog.id, row.id))
    const status = nextActive ? 'active' : 'inactive'
    const disabledReason = nextActive
      ? null
      : (existing.setting?.disabledReason ?? null)
    await tx
      .insert(modelSettings)
      .values({
        modelId: row.id,
        isActive: nextActive,
        status,
        disabledReason,
        updatedBy: session.user.id,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: modelSettings.modelId,
        set: {
          isActive: nextActive,
          status,
          disabledReason,
          updatedBy: session.user.id,
          updatedAt: now,
        },
      })
    await tx.insert(auditLogs).values({
      adminId: session.user.id,
      adminEmail: session.user.email,
      action: 'model.update',
      targetId: row.id,
      targetType: 'model',
      metadata: modelAuditMetadata(
        session,
        { id: row.id, displayName: next.displayName },
        {
          modelId: row.routerModelId,
          before,
          after: auditConfig({
            displayName: next.displayName,
            vendor: next.vendor,
            provider: next.provider,
            description: next.description,
            iconKey: next.iconKey,
            intelligenceIndex: next.intelligenceIndex,
            modelTier: nextPolicy?.id ?? null,
            capabilityStatus: next.capabilityStatus,
            creditCost: nextPolicy
              ? nextPolicy.creditCost
              : legacyActiveMissingIndex
                ? numericCreditCost(rowPolicy(row).creditCost)
                : null,
            benchmarkSourceUrl: next.benchmarkSourceUrl,
            benchmarkVersion: next.benchmarkVersion,
            benchmarkVerifiedAt: next.benchmarkVerifiedAt,
          }),
          previousStatus: existing.label.status,
          status,
        },
      ),
      createdAt: now,
    })
  })

  invalidateCatalogCache()
  return {
    success: true,
    modelId: row.routerModelId,
    status: nextActive ? 'active' : 'inactive',
    evaluationStatus: row.evaluationStatus,
  }
}

export async function retireAdminModelCore({
  request,
  modelId: rawModelId,
}: {
  request: Request
  modelId: string
}): Promise<AdminMutationResult> {
  const session = await requireAdminSession(request)
  if (rawModelId.trim().toLowerCase() === RESERVED_MODEL_ID) {
    throw new AppError('Auto tidak dapat dihapus', 400, 'ERR-MODEL-RESERVED')
  }
  const modelId = adminModelIdSchema.parse(rawModelId)
  const existing = await findModelRecord(modelId)
  if (!existing || existing.label.status === 'retired') {
    throw new AppError('Model tidak ditemukan', 404, 'ERR-003')
  }

  const now = new Date()
  await db.transaction(async (tx) => {
    await tx
      .update(modelCatalog)
      .set({ updatedAt: now })
      .where(eq(modelCatalog.id, existing.row.id))
    await tx
      .insert(modelSettings)
      .values({
        modelId: existing.row.id,
        isActive: false,
        status: 'retired',
        disabledReason: null,
        retiredAt: now,
        updatedBy: session.user.id,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: modelSettings.modelId,
        set: {
          isActive: false,
          status: 'retired',
          disabledReason: null,
          retiredAt: now,
          updatedBy: session.user.id,
          updatedAt: now,
        },
      })
    await tx.insert(auditLogs).values({
      adminId: session.user.id,
      adminEmail: session.user.email,
      action: 'model.delete',
      targetId: existing.row.id,
      targetType: 'model',
      metadata: modelAuditMetadata(
        session,
        {
          id: existing.row.id,
          displayName: existing.row.displayName,
        },
        {
          modelId: existing.row.routerModelId,
          evaluationStatus: existing.row.evaluationStatus,
          previousStatus: existing.label.status,
          status: 'retired',
        },
      ),
      createdAt: now,
    })
  })

  invalidateCatalogCache()
  return {
    success: true,
    modelId: existing.row.routerModelId,
    status: 'retired',
    evaluationStatus: existing.row.evaluationStatus,
  }
}

export async function publishAdminModelCore({
  request,
  ...rawInput
}: PublishAdminModelInput & {
  request: Request
}): Promise<AdminMutationResult> {
  const session = await requireAdminSession(request)
  const input = publishAdminModelInputSchema.parse(rawInput)
  let evidence: ReturnType<typeof loadEvaluation>
  try {
    evidence = loadEvaluation(input.run, input.modelId)
  } catch {
    throw new AppError(
      'Bukti evaluasi tidak lengkap atau tidak valid',
      422,
      'ERR-MODEL-EVIDENCE',
    )
  }
  const now = new Date()
  const evidenceRef = `${input.run}:${evidence.evidenceHash}`
  const result = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(modelCatalog)
      .where(eq(modelCatalog.routerModelId, input.modelId))
      .for('update')
    const [setting] = existing
      ? await tx
          .select()
          .from(modelSettings)
          .where(eq(modelSettings.modelId, existing.id))
          .for('update')
      : []
    if (!existing || existing.isVirtual || setting?.status === 'retired')
      throw new AppError('Model tidak ditemukan', 404, 'ERR-003')
    if (existing.evidenceRef === evidenceRef)
      return {
        success: true,
        modelId: input.modelId,
        status: setting?.status ?? 'active',
        evaluationStatus: 'verified',
      } as const
    if (
      existing.evaluationStatus === 'verified' &&
      existing.lastEvaluated &&
      evidence.observedAt <= existing.lastEvaluated
    )
      throw new AppError('Bukti evaluasi lebih lama', 409, 'ERR-MODEL-EVIDENCE')
    const groups = evidence.categories
    const core = groups.find((g) => g.category === 'coding')?.score ?? 0
    const reason = groups.find((g) => g.category === 'reasoning')?.score ?? 0
    const capabilityStatus: CapabilityStatusMap = {
      text: 'supported',
      vision: evidence.vision === 'supported' ? 'supported' : 'unsupported',
      files: existing.capabilities.files ? 'supported' : 'unsupported',
      tools: 'unsupported',
      reasoning: 'unsupported',
      structuredOutput: 'unsupported',
    }
    const policy = modelTierPolicyForIndex(existing.intelligenceIndex)
    const legacyActive =
      isLegacyActiveRow(existing) && setting?.status === 'active'
    const nextActive = policy !== null || legacyActive
    const nextStatus = nextActive
      ? ('active' as const)
      : (setting?.status ?? ('inactive' as const))
    await tx
      .update(modelCatalog)
      .set({
        intelligenceScore: Math.round(evidence.score),
        confidence: 'medium',
        ...(policy ? policyColumns(policy) : {}),
        capabilityStatus,
        capabilities: capabilitiesFromStatus(capabilityStatus),
        routingProfile:
          evidence.bars === 2
            ? 'lightweight'
            : core > reason
              ? 'coding'
              : reason > core
                ? 'reasoning'
                : 'general',
        evaluationStatus: 'verified',
        evaluationSuiteVersion: evidence.suiteVersion,
        evidenceRef,
        visionStatus: evidence.vision,
        visionEvidence: evidenceRef,
        evaluationNotes: JSON.stringify({
          score: evidence.score,
          categories: groups,
          suiteHash: evidence.suiteHash,
          connectivity: 'valid',
          exactRoute: input.modelId,
        }),
        provenance: evidence.runnerVersion,
        lastEvaluated: evidence.observedAt,
        observedAt: new Date(evidence.observedAt),
        updatedAt: now,
      })
      .where(eq(modelCatalog.id, existing.id))
    await tx
      .insert(modelSettings)
      .values({
        modelId: existing.id,
        isActive: nextActive,
        status: nextStatus,
        disabledReason: nextActive
          ? null
          : (setting?.disabledReason ??
            'Isi Intelligence Index untuk menentukan tier dan biaya kredit.'),
        updatedBy: session.user.id,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: modelSettings.modelId,
        set: {
          isActive: nextActive,
          status: nextStatus,
          disabledReason: nextActive
            ? null
            : (setting?.disabledReason ??
              'Isi Intelligence Index untuk menentukan tier dan biaya kredit.'),
          updatedBy: session.user.id,
          updatedAt: now,
        },
      })
    await tx.insert(auditLogs).values({
      adminId: session.user.id,
      adminEmail: session.user.email,
      action: 'model.update',
      targetId: existing.id,
      targetType: 'model',
      metadata: modelAuditMetadata(
        session,
        { id: existing.id, displayName: existing.displayName },
        {
          modelId: input.modelId,
          evidenceRef,
          modelTier: policy?.id ?? null,
          creditCost: policy?.creditCost ?? null,
        },
      ),
      createdAt: now,
    })
    return {
      success: true,
      modelId: input.modelId,
      status: nextStatus,
      evaluationStatus: 'verified',
    } as const
  })
  invalidateCatalogCache()
  return result
}

const PROBE_RATE_LIMIT = { limit: 10, windowMs: 60_000 } as const

export async function probeAdminModelCore({
  request,
  modelId: rawModelId,
}: {
  request: Request
  modelId: string
}): Promise<ConnectionProbe> {
  const session = await requireAdminSession(request)
  const modelId = adminModelIdSchema.parse(rawModelId)
  const limit = checkRateLimit({
    key: `admin-probe:${session.user.id}`,
    ...PROBE_RATE_LIMIT,
  })
  if (!limit.allowed) {
    throw new AppError('Terlalu banyak uji koneksi', 429, 'ERR-017')
  }

  const existing = await findModelRecord(modelId)
  let result: ConnectionProbe
  try {
    result = await probeModelConnection(modelId, getGatewayProbeConfig())
  } catch {
    throw new AppError(
      'Gateway inferensi tidak dapat dihubungi. Periksa konfigurasi server.',
      503,
      'ERR-MODEL-PROBE-UNAVAILABLE',
    )
  }
  const targetId = existing?.row.id ?? modelId
  await db.transaction(async (tx) => {
    const now = new Date()
    if (existing) {
      await tx
        .update(modelSettings)
        .set({ lastCheckedAt: now, updatedBy: session.user.id, updatedAt: now })
        .where(eq(modelSettings.modelId, existing.row.id))
      if (!existing.setting) {
        await tx
          .insert(modelSettings)
          .values({
            modelId: existing.row.id,
            isActive: existing.label.status === 'active',
            status: existing.label.status,
            disabledReason: null,
            updatedBy: session.user.id,
            lastCheckedAt: now,
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoNothing({ target: modelSettings.modelId })
      }
    }
    await tx.insert(auditLogs).values({
      adminId: session.user.id,
      adminEmail: session.user.email,
      action: 'model.connection_test',
      targetId,
      targetType: 'model',
      metadata: modelAuditMetadata(
        session,
        {
          id: targetId,
          displayName: existing?.row.displayName ?? modelId,
        },
        {
          modelId,
          outcome: result.outcome,
          result: result.outcome === 'valid' ? 'success' : 'failure',
          listed: result.listed,
          httpStatus: result.httpStatus,
          provenanceVerified: result.provenanceVerified,
          durationMs: result.durationMs,
          checkedAt: result.checkedAt,
        },
      ),
      createdAt: now,
    })
  })

  invalidateCatalogCache()
  return result
}

export async function updateModelAvailabilityCore(params: {
  modelId: string
  isActive: boolean
  disabledReason?: string | null
  request: Request
}): Promise<{
  success: true
  modelId: string
  isActive: boolean
  disabledReason: string | null
}> {
  const session = await requireAdminSession(params.request)
  if (params.modelId.trim().toLowerCase() === RESERVED_MODEL_ID) {
    throw new AppError(
      'Auto adalah router virtual dan statusnya selalu aktif.',
      400,
      'ERR-MODEL-RESERVED',
    )
  }
  const existing = await findModelRecord(params.modelId)
  if (!existing || existing.label.status === 'retired') {
    throw new AppError('Model tidak ditemukan', 404, 'ERR-003')
  }
  const capabilityStatus = capabilityStatusOfRow(existing.row)
  if (params.isActive) {
    assertModelActivatable({
      capabilityStatus,
      intelligenceIndex: existing.row.intelligenceIndex,
      allowLegacyMissingIndex:
        existing.setting?.status === 'active' &&
        isLegacyActiveRow(existing.row),
    })
  }

  const now = new Date()
  const disabledReason = params.disabledReason ?? null
  const status = params.isActive ? ('active' as const) : ('inactive' as const)

  await db.transaction(async (tx) => {
    const previous = existing.setting
    await tx
      .insert(modelSettings)
      .values({
        modelId: existing.row.id,
        isActive: params.isActive,
        status,
        disabledReason,
        updatedBy: session.user.id,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: modelSettings.modelId,
        set: {
          isActive: params.isActive,
          status,
          disabledReason,
          updatedBy: session.user.id,
          updatedAt: now,
        },
      })

    await tx.insert(auditLogs).values({
      adminId: session.user.id,
      adminEmail: session.user.email,
      action: params.isActive ? 'model.enable' : 'model.disable',
      targetId: existing.row.id,
      targetType: 'model',
      metadata: modelAuditMetadata(
        session,
        { id: existing.row.id, displayName: existing.row.displayName },
        {
          modelId: existing.row.routerModelId,
          previousStatus: previous?.status ?? existing.label.status,
          status,
          reason: sanitizeAuditText(disabledReason),
          disabledReason: sanitizeAuditText(disabledReason),
          previousReason: sanitizeAuditText(previous?.disabledReason),
        },
      ),
      createdAt: now,
    })
  })

  invalidateCatalogCache()

  return {
    success: true,
    modelId: existing.row.id,
    isActive: params.isActive,
    disabledReason,
  }
}
