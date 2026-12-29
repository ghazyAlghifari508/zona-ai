import { eq } from 'drizzle-orm'
import { createAuditMetadata } from '../../lib/admin/audit-metadata'
import { requireAdminSession } from '../../lib/auth/admin-guard'
import type { AuthSession } from '../../lib/auth/session'
import { db } from '../../lib/db/index'
import { auditLogs, modelCatalog, modelSettings } from '../../lib/db/schema'
import { modelActivationBlockers } from '../../lib/models/activation'
import {
  type CapabilityStatusMap,
  capabilitiesFromStatus,
  capabilityStatusFromRecord,
  legacyCapabilityStatus,
} from '../../lib/models/capabilities'
import {
  type CatalogSeedRow,
  routingProfileSchema,
} from '../../lib/models/catalog-contract'
import {
  creditTierForModelTier,
  modelTierPolicyForIndex,
} from '../../lib/models/model-policy'
import {
  type CatalogFetchFailureKind,
  fetchGatewayCatalog,
  type GatewayCatalogFetchResult,
} from '../../lib/models/model-probe'
import {
  MAX_MODEL_IMPORT_BYTES,
  type ModelExportDocument,
  type ModelImportApplyResult,
  type ModelImportAvailability,
  type ModelImportConflict,
  type ModelImportDiscovery,
  type ModelImportInvalidRecord,
  type ModelImportMode,
  type ModelImportPreview,
  type ModelImportPreviewRecord,
  modelExportDocumentSchema,
  modelImportApplyResultSchema,
  modelImportEnvelopeSchema,
  modelImportPreviewSchema,
  portableModelConfigSchema,
} from '../../lib/models/model-transfer'
import { isProviderIconKey } from '../../lib/models/provider-icons'
import { checkRateLimit } from '../../lib/security/rate-limit'
import { AppError } from '../../lib/utils/errors'
import { invalidateCatalogCache, loadCatalogSnapshot } from './model-catalog'
import {
  MODEL_DISCOVERY_MESSAGES,
  type ModelDiscoveryOutcome,
} from './model-discovery'

if (typeof window !== 'undefined') {
  throw new Error('src/server/core/model-transfer.ts is server-only')
}

type TransferRow = CatalogSeedRow

const NEW_MODEL_DEFAULTS = {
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
  routingPriority: 0,
  routingProfile: 'general',
  isVirtual: false,
  evaluationStatus: 'pending',
  visionStatus: 'not-tested',
  provenance: 'admin-config',
} as const

function policyColumns(intelligenceIndex: number | null) {
  const policy = modelTierPolicyForIndex(intelligenceIndex)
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

const FAILURE_OUTCOME: Record<CatalogFetchFailureKind, ModelDiscoveryOutcome> =
  {
    auth_failure: 'auth_failure',
    timeout: 'timeout',
    invalid_response: 'invalid_response',
    connection_unavailable: 'connection_unavailable',
    discovery_unavailable: 'discovery_unavailable',
  }

function actorOf(session: AuthSession) {
  return {
    id: session.user.id,
    displayName: session.user.name ?? session.user.email,
  }
}

function readImportJson(content: string): unknown {
  const byteLength = new TextEncoder().encode(content).length
  if (byteLength > MAX_MODEL_IMPORT_BYTES) {
    throw new AppError(
      'Ukuran file konfigurasi melebihi batas 512 KB.',
      413,
      'ERR-MODEL-IMPORT-SIZE',
    )
  }
  try {
    return JSON.parse(content)
  } catch {
    throw new AppError(
      'File konfigurasi bukan JSON yang valid.',
      400,
      'ERR-MODEL-IMPORT-JSON',
    )
  }
}

function schemaIssueDetail(
  issues: readonly { path: readonly PropertyKey[]; message: string }[],
): string {
  const issue = issues[0]
  if (!issue) return 'struktur tidak dikenali'
  return issue.path.length
    ? issue.path.map(String).join('.')
    : 'struktur tidak dikenali'
}

function parseContent(content: string): ModelExportDocument {
  const parsed = readImportJson(content)
  const document = modelExportDocumentSchema.safeParse(parsed)
  if (!document.success) {
    throw new AppError(
      `Dokumen konfigurasi model tidak valid (${schemaIssueDetail(document.error.issues)}).`,
      422,
      'ERR-MODEL-IMPORT-SCHEMA',
    )
  }
  const seen = new Set<string>()
  for (const model of document.data.models) {
    if (seen.has(model.upstreamModelId)) {
      throw new AppError(
        `ID model duplikat dalam dokumen: ${model.upstreamModelId}.`,
        422,
        'ERR-MODEL-IMPORT-DUPLICATE',
      )
    }
    seen.add(model.upstreamModelId)
  }
  return document.data
}

function previewModelId(raw: unknown): string | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const candidate = (raw as Record<string, unknown>).upstreamModelId
  if (typeof candidate !== 'string') return null
  const cleaned = [...candidate.trim()]
    .filter((char) => {
      const code = char.codePointAt(0) ?? 0
      return code >= 32 && code !== 127
    })
    .join('')
    .slice(0, 200)
  return cleaned.length > 0 ? cleaned : null
}

function parsePreviewContent(content: string): {
  total: number
  document: ModelExportDocument
  invalidRecords: ModelImportInvalidRecord[]
  conflicts: ModelImportConflict[]
} {
  const parsed = readImportJson(content)
  const envelopeResult = modelImportEnvelopeSchema.safeParse(parsed)
  if (!envelopeResult.success) {
    throw new AppError(
      `Dokumen konfigurasi model tidak valid (${schemaIssueDetail(envelopeResult.error.issues)}).`,
      422,
      'ERR-MODEL-IMPORT-SCHEMA',
    )
  }
  const envelope = envelopeResult.data
  const invalidRecords: ModelImportInvalidRecord[] = []
  const validByRoute = new Map<
    string,
    Array<{ index: number; model: ModelExportDocument['models'][number] }>
  >()
  envelope.models.forEach((raw, index) => {
    const parsedModel = portableModelConfigSchema.safeParse(raw)
    if (!parsedModel.success) {
      const details = parsedModel.error.issues
        .slice(0, 3)
        .map((issue) => {
          const path = issue.path.length
            ? issue.path.map(String).join('.')
            : 'record'
          return `${path}: ${issue.message}`
        })
        .join('; ')
      invalidRecords.push({
        index: index + 1,
        upstreamModelId: previewModelId(raw),
        message: `Record tidak valid (${details}).`.slice(0, 320),
      })
      return
    }
    const entries = validByRoute.get(parsedModel.data.upstreamModelId) ?? []
    entries.push({ index: index + 1, model: parsedModel.data })
    validByRoute.set(parsedModel.data.upstreamModelId, entries)
  })
  const conflicts: ModelImportConflict[] = []
  const models: ModelExportDocument['models'] = []
  for (const [upstreamModelId, entries] of validByRoute) {
    if (entries.length > 1) {
      conflicts.push({
        upstreamModelId,
        indices: entries.map((entry) => entry.index),
        message: 'ID model duplikat dalam dokumen impor.',
      })
      continue
    }
    const entry = entries[0]
    if (entry) models.push(entry.model)
  }
  return {
    total: envelope.models.length,
    document: {
      format: envelope.format,
      version: envelope.version,
      exportedAt: envelope.exportedAt,
      models,
    },
    invalidRecords,
    conflicts,
  }
}

function rowCapabilityStatus(row: TransferRow): CapabilityStatusMap {
  return (
    capabilityStatusFromRecord(row.capabilityStatus) ??
    legacyCapabilityStatus({
      capabilities: row.capabilities,
      visionStatus: row.visionStatus,
    })
  )
}

function normalizedAliases(value: readonly string[]): string[] {
  return [...value].sort()
}

function diffRecord(
  row: TransferRow,
  record: ModelExportDocument['models'][number],
): string[] {
  const changes: string[] = []
  if (row.displayName !== record.displayName) changes.push('Nama tampilan')
  if (row.provider !== record.provider) changes.push('Provider')
  if (row.vendor !== record.vendor) changes.push('Pengembang')
  if (row.description !== record.description) changes.push('Deskripsi')
  if (
    JSON.stringify(normalizedAliases(row.searchAliases)) !==
    JSON.stringify(normalizedAliases(record.searchAliases))
  ) {
    changes.push('Alias pencarian')
  }
  if ((row.iconKey ?? null) !== record.iconKey) changes.push('Ikon')
  if ((row.intelligenceIndex ?? null) !== record.intelligenceIndex) {
    changes.push('Intelligence Index')
  }
  if (
    row.benchmarkSourceUrl !== record.benchmark.sourceUrl ||
    row.benchmarkVersion !== record.benchmark.version ||
    row.benchmarkVerifiedAt !== record.benchmark.verifiedAt
  ) {
    changes.push('Metadata benchmark')
  }
  if (
    JSON.stringify(rowCapabilityStatus(row)) !==
    JSON.stringify(record.capabilities)
  ) {
    changes.push('Kapabilitas')
  }
  if ((row.contextWindow ?? null) !== record.contextWindow) {
    changes.push('Konteks')
  }
  if ((row.maxOutput ?? null) !== record.maxOutput) {
    changes.push('Maks. output')
  }
  if (row.routingPriority !== record.routingPriority) changes.push('Urutan')
  if (row.routingProfile !== record.routingProfile) {
    changes.push('Profil routing')
  }
  if ((row.status === 'active') !== record.enabled) {
    changes.push('Status aktif')
  }
  if (row.status === 'retired' && record.enabled) {
    changes.push('Status arsip')
  }
  return changes
}

function catalogDiscoveryForPreview(
  catalog: GatewayCatalogFetchResult,
): ModelImportDiscovery {
  if (catalog.ok) return { status: 'ok', kind: null, message: null }
  return {
    status: 'unavailable',
    kind: catalog.kind,
    message: MODEL_DISCOVERY_MESSAGES[FAILURE_OUTCOME[catalog.kind]],
  }
}

function availabilityFor(
  id: string,
  catalog: GatewayCatalogFetchResult,
): { availability: ModelImportAvailability; message: string | null } {
  if (!catalog.ok) {
    return {
      availability: 'unknown',
      message: `Katalog 9Router tujuan tidak dapat diverifikasi: ${MODEL_DISCOVERY_MESSAGES[FAILURE_OUTCOME[catalog.kind]]}`,
    }
  }
  return catalog.models.some((model) => model.id === id)
    ? { availability: 'available', message: null }
    : {
        availability: 'absent',
        message: 'Model tidak ada di katalog 9Router tujuan.',
      }
}

async function buildPreview(
  document: ModelExportDocument,
  catalog: GatewayCatalogFetchResult,
  issues: {
    total?: number
    invalidRecords?: ModelImportInvalidRecord[]
    conflicts?: ModelImportConflict[]
  } = {},
): Promise<ModelImportPreview> {
  const snapshot = await loadCatalogSnapshot()
  const invalidRecords = issues.invalidRecords ?? []
  const conflicts = issues.conflicts ?? []
  const rowsByRoute = new Map(
    snapshot.rows.map((row) => [row.routerModelId, row] as const),
  )
  const records: ModelImportPreviewRecord[] = []
  let create = 0
  let update = 0
  let unchanged = 0
  let unavailable = 0
  let blockedActivation = 0

  for (const record of document.models) {
    const current = rowsByRoute.get(record.upstreamModelId)
    const changes = current ? diffRecord(current, record) : []
    const action = !current
      ? 'create'
      : changes.length === 0 &&
          !(current.status === 'retired' && record.enabled)
        ? 'unchanged'
        : 'update'
    if (action === 'create') create += 1
    else if (action === 'update') update += 1
    else unchanged += 1
    const availability = availabilityFor(record.upstreamModelId, catalog)
    if (availability.availability !== 'available') unavailable += 1
    const activationBlockers = modelActivationBlockers({
      capabilityStatus: record.capabilities,
      intelligenceIndex: record.intelligenceIndex,
    })
    const activatableByConfig = activationBlockers.length === 0
    const willEnable =
      record.enabled &&
      availability.availability === 'available' &&
      activatableByConfig
    const willSaveDisabled = record.enabled && !willEnable
    if (willSaveDisabled) blockedActivation += 1
    const activationMessage =
      activationBlockers.length > 0
        ? `Belum dapat diaktifkan: ${activationBlockers.join(' ')}`
        : null
    records.push({
      upstreamModelId: record.upstreamModelId,
      displayName: record.displayName,
      vendor: record.vendor,
      provider: record.provider,
      iconKey: record.iconKey,
      enabled: record.enabled,
      action,
      changes: Array.from(new Set(changes)),
      availability: availability.availability,
      availabilityMessage: availability.message ?? activationMessage,
      willEnable,
      willSaveDisabled,
    })
  }

  return modelImportPreviewSchema.parse({
    format: document.format,
    version: document.version,
    exportedAt: document.exportedAt,
    discovery: catalogDiscoveryForPreview(catalog),
    counts: {
      total: issues.total ?? records.length,
      create,
      update,
      unchanged,
      unavailable,
      blockedActivation,
      invalid: invalidRecords.length,
      conflict: conflicts.reduce(
        (total, conflict) => total + conflict.indices.length,
        0,
      ),
    },
    records,
    invalidRecords,
    conflicts,
  })
}

function portableConfigFromRow(
  row: TransferRow,
  status: 'active' | 'inactive' | 'retired',
): ModelExportDocument['models'][number] | null {
  if (row.isVirtual || status === 'retired') return null
  return {
    upstreamModelId: row.routerModelId,
    displayName: row.displayName,
    provider: row.provider,
    vendor: row.vendor,
    description: row.description,
    searchAliases: [...row.searchAliases],
    iconKey: isProviderIconKey(row.iconKey) ? row.iconKey : null,
    intelligenceIndex: row.intelligenceIndex,
    benchmark: {
      sourceUrl: row.benchmarkSourceUrl,
      version: row.benchmarkVersion,
      verifiedAt: row.benchmarkVerifiedAt,
    },
    capabilities: rowCapabilityStatus(row),
    enabled: status === 'active',
    contextWindow: row.contextWindow,
    maxOutput: row.maxOutput,
    routingPriority: row.routingPriority,
    routingProfile: routingProfileSchema.parse(row.routingProfile),
  }
}

export async function exportAdminModelsCore({
  request,
}: {
  request: Request
}): Promise<ModelExportDocument> {
  const session = await requireAdminSession(request)
  const snapshot = await loadCatalogSnapshot()
  const models = snapshot.rows
    .map((row) => portableConfigFromRow(row, row.status))
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
    .sort((a, b) => a.upstreamModelId.localeCompare(b.upstreamModelId))
  const document = modelExportDocumentSchema.parse({
    format: 'zonallm-models',
    version: 1,
    exportedAt: new Date().toISOString(),
    models,
  })
  await db.insert(auditLogs).values({
    adminId: session.user.id,
    adminEmail: session.user.email,
    action: 'model.export',
    targetType: 'model',
    targetId: 'model-config-export',
    metadata: createAuditMetadata({
      actor: actorOf(session),
      target: {
        id: 'model-config-export',
        displayName: 'Ekspor konfigurasi model',
      },
      details: {
        count: document.models.length,
        version: document.version,
      },
    }),
    createdAt: new Date(),
  })
  return document
}

export async function previewModelImportCore(
  {
    request,
    content,
  }: {
    request: Request
    content: string
  },
  deps: {
    fetchCatalog?: () => Promise<GatewayCatalogFetchResult>
  } = {},
): Promise<ModelImportPreview> {
  const session = await requireAdminSession(request)
  const limit = checkRateLimit({
    key: `admin-model-import-preview:${session.user.id}`,
    limit: 30,
    windowMs: 60_000,
  })
  if (!limit.allowed) {
    throw new AppError('Terlalu banyak pratinjau impor', 429, 'ERR-017')
  }
  const previewInput = parsePreviewContent(content)
  const catalog = await (deps.fetchCatalog ?? (() => fetchGatewayCatalog()))()
  return modelImportPreviewSchema.parse(
    await buildPreview(previewInput.document, catalog, {
      total: previewInput.total,
      invalidRecords: previewInput.invalidRecords,
      conflicts: previewInput.conflicts,
    }),
  )
}

export async function applyModelImportCore(
  {
    request,
    content,
    mode,
    allowDisabledFallback,
  }: {
    request: Request
    content: string
    mode: ModelImportMode
    allowDisabledFallback: boolean
  },
  deps: {
    fetchCatalog?: () => Promise<GatewayCatalogFetchResult>
  } = {},
): Promise<ModelImportApplyResult> {
  const session = await requireAdminSession(request)
  const limit = checkRateLimit({
    key: `admin-model-import:${session.user.id}`,
    limit: 10,
    windowMs: 60_000,
  })
  if (!limit.allowed) {
    throw new AppError('Terlalu banyak impor konfigurasi', 429, 'ERR-017')
  }
  const document = parseContent(content)
  const catalog = await (deps.fetchCatalog ?? (() => fetchGatewayCatalog()))()
  const preview = await buildPreview(document, catalog)

  const now = new Date()
  const previewByRoute = new Map(
    preview.records.map((record) => [record.upstreamModelId, record] as const),
  )

  let created = 0
  let updated = 0
  let unchanged = 0
  let skipped = 0
  let savedDisabled = 0

  await db.transaction(async (tx) => {
    const snapshot = await loadCatalogSnapshot(tx)
    const existingByRoute = new Map(
      snapshot.rows.map((row) => [row.routerModelId, row] as const),
    )
    for (const record of document.models) {
      const existing = existingByRoute.get(record.upstreamModelId)
      const previewRecord = previewByRoute.get(record.upstreamModelId)
      if (!previewRecord) continue
      if (mode === 'add_missing' && existing) {
        skipped += 1
        continue
      }
      if (previewRecord.action === 'unchanged') {
        unchanged += 1
        continue
      }
      if (previewRecord.willSaveDisabled && !allowDisabledFallback) {
        skipped += 1
        continue
      }
      const willEnable = previewRecord.willEnable
      const recordSavedDisabled =
        previewRecord.willSaveDisabled && allowDisabledFallback
      if (recordSavedDisabled) savedDisabled += 1

      const capabilityStatus = record.capabilities
      const capabilities = capabilitiesFromStatus(capabilityStatus)
      const derivedColumns = policyColumns(record.intelligenceIndex)
      const disabledReason = recordSavedDisabled
        ? previewRecord.availability !== 'available'
          ? 'Tidak tersedia di katalog 9Router tujuan.'
          : (previewRecord.availabilityMessage ??
            'Model belum dapat diaktifkan.')
        : null
      const preserveRetired = existing?.status === 'retired' && !record.enabled

      if (existing) {
        await tx
          .update(modelCatalog)
          .set({
            displayName: record.displayName,
            provider: record.provider,
            vendor: record.vendor,
            description: record.description,
            searchAliases: record.searchAliases,
            iconKey: record.iconKey,
            intelligenceIndex: record.intelligenceIndex,
            benchmarkSourceUrl: record.benchmark.sourceUrl,
            benchmarkVersion: record.benchmark.version,
            benchmarkVerifiedAt: record.benchmark.verifiedAt,
            ...derivedColumns,
            capabilityStatus,
            capabilities,
            contextWindow: record.contextWindow,
            maxOutput: record.maxOutput,
            routingPriority: record.routingPriority,
            routingProfile: record.routingProfile,
            updatedAt: now,
          })
          .where(eq(modelCatalog.id, existing.id))
        const status = preserveRetired
          ? 'retired'
          : willEnable
            ? 'active'
            : 'inactive'
        if (!preserveRetired) {
          await tx
            .insert(modelSettings)
            .values({
              modelId: existing.id,
              isActive: willEnable,
              status,
              disabledReason,
              retiredAt: null,
              updatedBy: session.user.id,
              createdAt: now,
              updatedAt: now,
            })
            .onConflictDoUpdate({
              target: modelSettings.modelId,
              set: {
                isActive: willEnable,
                status,
                disabledReason,
                retiredAt: null,
                updatedBy: session.user.id,
                updatedAt: now,
              },
            })
        }
        await tx.insert(auditLogs).values({
          adminId: session.user.id,
          adminEmail: session.user.email,
          action: 'model.update',
          targetId: existing.id,
          targetType: 'model',
          metadata: createAuditMetadata({
            actor: actorOf(session),
            target: { id: existing.id, displayName: record.displayName },
            details: {
              modelId: record.upstreamModelId,
              via: 'import',
              mode,
              changes: previewRecord.changes,
              status,
              availability: previewRecord.availability,
            },
          }),
          createdAt: now,
        })
        updated += 1
      } else {
        const targetId = record.upstreamModelId
        await tx.insert(modelCatalog).values({
          id: targetId,
          routerModelId: record.upstreamModelId,
          displayName: record.displayName,
          provider: record.provider,
          vendor: record.vendor,
          description: record.description,
          searchAliases: record.searchAliases,
          iconKey: record.iconKey,
          intelligenceIndex: record.intelligenceIndex,
          benchmarkSourceUrl: record.benchmark.sourceUrl,
          benchmarkVersion: record.benchmark.version,
          benchmarkVerifiedAt: record.benchmark.verifiedAt,
          ...NEW_MODEL_DEFAULTS,
          ...derivedColumns,
          capabilityStatus,
          capabilities,
          contextWindow: record.contextWindow,
          maxOutput: record.maxOutput,
          routingPriority: record.routingPriority,
          routingProfile: record.routingProfile,
          createdAt: now,
          updatedAt: now,
        })
        await tx.insert(modelSettings).values({
          modelId: targetId,
          isActive: willEnable,
          status: willEnable ? 'active' : 'inactive',
          disabledReason,
          updatedBy: session.user.id,
          createdAt: now,
          updatedAt: now,
        })
        await tx.insert(auditLogs).values({
          adminId: session.user.id,
          adminEmail: session.user.email,
          action: 'model.create',
          targetId,
          targetType: 'model',
          metadata: createAuditMetadata({
            actor: actorOf(session),
            target: { id: targetId, displayName: record.displayName },
            details: {
              modelId: record.upstreamModelId,
              via: 'import',
              mode,
              status: willEnable ? 'active' : 'inactive',
              availability: previewRecord.availability,
            },
          }),
          createdAt: now,
        })
        created += 1
      }
    }

    await tx.insert(auditLogs).values({
      adminId: session.user.id,
      adminEmail: session.user.email,
      action: 'model.import',
      targetId: 'model-config-import',
      targetType: 'model',
      metadata: createAuditMetadata({
        actor: actorOf(session),
        target: {
          id: 'model-config-import',
          displayName: 'Impor konfigurasi model',
        },
        details: {
          mode,
          allowDisabledFallback,
          total: document.models.length,
          created,
          updated,
          unchanged,
          skipped,
          savedDisabled,
          discovery: preview.discovery.status,
        },
      }),
      createdAt: now,
    })
  })

  invalidateCatalogCache()
  return modelImportApplyResultSchema.parse({
    created,
    updated,
    unchanged,
    skipped,
    savedDisabled,
    total: document.models.length,
  })
}
