import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { eq, inArray } from 'drizzle-orm'
import { z } from 'zod'
import { createAuditMetadata } from '../../lib/admin/audit-metadata'
import { db } from '../../lib/db/index'
import {
  auditLogs,
  modelCatalog,
  modelSettings,
  users,
} from '../../lib/db/schema'
import { p1CapabilitySchema } from '../../lib/models/p1-capabilities'
import { p1ReportSchema } from '../../lib/models/p1-evidence'
import {
  type P1CatalogEntryPlan,
  planP1Integration,
} from '../../lib/models/p1-integration'

const reportPathSchema = z.string().min(1)

async function selectActor(email?: string) {
  const rows = email
    ? await db.select().from(users).where(eq(users.email, email)).limit(1)
    : await db
        .select()
        .from(users)
        .where(eq(users.role, 'admin'))
        .orderBy(users.createdAt)
        .limit(1)
  const actor = rows[0]
  if (!actor) throw new Error('No admin actor found for this operation')
  return actor
}

async function applyPlan(
  entries: readonly P1CatalogEntryPlan[],
  actor: { id: string; email: string; name: string | null },
) {
  const routes = entries.map((entry) => entry.route)
  const existingCatalog =
    routes.length > 0
      ? await db
          .select()
          .from(modelCatalog)
          .where(inArray(modelCatalog.routerModelId, routes))
      : []
  const existingIds = existingCatalog.map((row) => row.id)
  const existingSettings =
    existingIds.length > 0
      ? await db
          .select()
          .from(modelSettings)
          .where(inArray(modelSettings.modelId, existingIds))
      : []
  const byRoute = new Map(
    existingCatalog.map((row) => [row.routerModelId, row]),
  )
  const settingByModel = new Map(
    existingSettings.map((row) => [row.modelId, row]),
  )
  const result = {
    created: [] as string[],
    updated: [] as string[],
    skipped: [] as string[],
  }
  for (const entry of entries) {
    const existing = byRoute.get(entry.route)
    if (existing?.evidenceRef === entry.catalog.evidenceRef) {
      result.skipped.push(entry.route)
      continue
    }
    const now = new Date()
    const targetId = existing?.id ?? entry.route
    const setting = settingByModel.get(targetId)
    await db.transaction(async (tx) => {
      if (existing) {
        await tx
          .update(modelCatalog)
          .set({ ...entry.catalog, updatedAt: now })
          .where(eq(modelCatalog.id, existing.id))
      } else {
        await tx.insert(modelCatalog).values({
          id: entry.route,
          routerModelId: entry.route,
          ...entry.catalog,
          createdAt: now,
          updatedAt: now,
        })
      }
      if (setting?.status !== 'retired') {
        await tx
          .insert(modelSettings)
          .values({
            modelId: targetId,
            isActive: entry.settings.isActive,
            status: entry.settings.status,
            disabledReason: entry.settings.disabledReason,
            updatedBy: actor.id,
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: modelSettings.modelId,
            set: {
              isActive: entry.settings.isActive,
              status: entry.settings.status,
              disabledReason: entry.settings.disabledReason,
              updatedBy: actor.id,
              updatedAt: now,
            },
          })
      }
      await tx.insert(auditLogs).values({
        adminId: actor.id,
        adminEmail: actor.email,
        action: existing ? 'model.update' : 'model.create',
        targetId,
        targetType: 'model',
        metadata: createAuditMetadata({
          actor: { id: actor.id, displayName: actor.name ?? actor.email },
          target: { id: targetId, displayName: entry.displayName },
          details: {
            modelId: entry.route,
            via: 'p1-catalog-cli',
            tier: entry.tier,
            rationale: entry.rationale,
            credit: entry.catalog.creditCostMax,
            intelligenceScore: entry.catalog.intelligenceScore,
            status: entry.settings.status,
            disabledReason: entry.settings.disabledReason,
          },
        }),
        createdAt: now,
      })
    })
    if (existing) result.updated.push(entry.route)
    else result.created.push(entry.route)
  }
  return result
}

async function main() {
  const { values } = parseArgs({
    options: {
      report: { type: 'string' },
      capabilities: { type: 'string' },
      apply: { type: 'boolean' },
      actor: { type: 'string' },
    },
  })
  const reportPath = reportPathSchema.parse(values.report)
  const report = p1ReportSchema.parse(
    JSON.parse(readFileSync(reportPath, 'utf8')),
  )
  const capabilities = values.capabilities
    ? z
        .record(z.string(), p1CapabilitySchema)
        .parse(JSON.parse(readFileSync(values.capabilities, 'utf8')))
    : {}
  const plan = planP1Integration({
    ...report,
    routes: report.routes.map((row) => ({
      ...row,
      capabilities: capabilities[row.route] ?? row.capabilities,
    })),
  })
  if (!values.apply) {
    for (const entry of plan)
      console.log(
        [
          entry.route,
          entry.tier,
          entry.catalog.intelligenceScore,
          entry.catalog.creditCostMax,
          entry.settings.status,
          entry.settings.disabledReason ?? '',
        ].join(' | '),
      )
    console.log(`DRY RUN: ${plan.length} target rows. Re-run with --apply.`)
    return
  }
  const actor = await selectActor(values.actor)
  const result = await applyPlan(plan, actor)
  console.log(JSON.stringify({ actor: actor.email, ...result }))
}

if (import.meta.main)
  await main()
    .catch((error) => {
      console.error(
        `P1 catalog failed: ${error instanceof Error ? error.message : 'unknown error'}`,
      )
      process.exitCode = 1
    })
    .finally(async () => {
      const { databaseClient } = await import('../../lib/db/index')
      await databaseClient.end()
    })
