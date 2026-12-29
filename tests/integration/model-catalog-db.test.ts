/**
 * @vitest-environment node
 */

import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { count, eq } from 'drizzle-orm'
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres, { type Sql } from 'postgres'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import * as schema from '../../src/lib/db/schema'
import {
  bootstrapModelCatalog,
  exportModelCatalog,
} from '../../src/lib/models/catalog-bootstrap'
import { validateCompareModelsAvailability } from '../../src/server/core/compare'
import { resolveInferenceModel } from '../../src/server/core/inference-model'
import {
  findHistoricalModelLabel,
  findOrphanModelSettings,
  getEligibleModel,
  getPublicCatalog,
  resolveAutoForInference,
  seedModelCatalogFromLegacy,
} from '../../src/server/core/model-catalog'
import { listCatalogCore } from '../../src/server/core/models'

const connectionString = process.env.ZONA_P1_TEST_DATABASE_URL ?? ''
// This suite recreates the public schema, so it may only run on a dedicated test database.
const databaseName = connectionString
  ? new URL(connectionString).pathname.replace(/^\//, '')
  : ''
const describeDb = databaseName.endsWith('_test') ? describe : describe.skip

describeDb('model catalog on isolated PostgreSQL', () => {
  let sql: Sql
  let database: PostgresJsDatabase<typeof schema>

  beforeAll(async () => {
    sql = postgres(connectionString, { max: 1 })
    await sql`DROP SCHEMA IF EXISTS drizzle CASCADE`
    await sql`DROP SCHEMA public CASCADE`
    await sql`CREATE SCHEMA public`
    database = drizzle(sql, { schema })
    await migrate(database, {
      migrationsFolder: path.resolve(process.cwd(), 'src/lib/db/migrations'),
    })
  })

  beforeEach(async () => {
    await sql`TRUNCATE model_aliases, model_catalog, model_settings CASCADE`
  })

  afterAll(async () => {
    await sql?.end()
  })

  it('bootstraps the current catalog atomically and preserves subsequent admin changes', async () => {
    const snapshot = JSON.parse(
      await readFile('src/lib/db/model-catalog.bootstrap.json', 'utf8'),
    )
    const parallel = postgres(connectionString, { max: 1 })
    try {
      const runs = await Promise.all([
        bootstrapModelCatalog(snapshot, database),
        bootstrapModelCatalog(snapshot, drizzle(parallel, { schema })),
      ])
      expect(runs.map(({ initialized }) => initialized).sort()).toEqual([
        false,
        true,
      ])
    } finally {
      await parallel.end()
    }
    const exported = await exportModelCatalog(database)
    expect(exported.version).toBe(1)
    expect(exported.models.map((row) => row.id)).toEqual(
      snapshot.models
        .map((row: { id: string }) => row.id)
        .sort((a: string, b: string) => a.localeCompare(b)),
    )
    for (const model of exported.models) {
      const original = snapshot.models.find(
        (row: { id: string }) => row.id === model.id,
      )
      expect(model.status).toBe(original.status)
      expect(model).toHaveProperty('iconKey')
      expect(model).toHaveProperty('intelligenceIndex')
      expect(model).toHaveProperty('benchmarkSourceUrl')
      expect(model).toHaveProperty('accessMode')
      expect(model).toHaveProperty('capabilityStatus')
      expect(model).toHaveProperty('creditCostConfigured')
    }
    const active = exported.models.find(
      (row) => row.status === 'active' && !row.isVirtual,
    )
    if (!active) throw new Error('Bootstrap requires an active model')

    await database
      .update(schema.modelSettings)
      .set({
        status: 'retired',
        isActive: false,
        disabledReason: 'test administrator change',
      })
      .where(eq(schema.modelSettings.modelId, active.id))
    await database
      .update(schema.modelCatalog)
      .set({ displayName: 'Updated display name' })
      .where(eq(schema.modelCatalog.id, active.id))
    expect(await bootstrapModelCatalog(snapshot, database)).toEqual({
      initialized: false,
    })
    expect(
      (await getPublicCatalog(database, true)).find(
        ({ id }) => id === active.id,
      ),
    ).toMatchObject({
      displayName: 'Updated display name',
      status: 'retired',
      isActive: false,
      disabledReason: 'test administrator change',
    })
    expect(
      await resolveAutoForInference({ prompt: 'Halo' }, database),
    ).toMatchObject({ credit: expect.any(Number) })
  })

  it('seeds 25 physical models plus Auto, idempotently', async () => {
    const first = await seedModelCatalogFromLegacy(database)
    const second = await seedModelCatalogFromLegacy(database)

    expect(first).toEqual({ catalogRows: 26, aliasRows: 2 })
    expect(second).toEqual({ catalogRows: 26, aliasRows: 2 })

    const rows = await database
      .select({ value: count() })
      .from(schema.modelCatalog)
    expect(rows[0]?.value).toBe(26)
  })

  it('keeps exact routes distinct and maps legacy aliases to one canonical row', async () => {
    await seedModelCatalogFromLegacy(database)

    const sol = await getEligibleModel('gpt-5.6-sol', database)
    const solByRoute = await getEligibleModel('cx/gpt-5.6-sol', database)
    const qwen = await getEligibleModel('qwen3.8-flash', database)
    const terra = await getEligibleModel('cx/gpt-5.6-terra', database)

    expect(sol?.id).toBe('cx/gpt-5.6-sol')
    expect(solByRoute?.id).toBe(sol?.id)
    expect(qwen?.id).toBe('bai/qwen3.8-flash')
    expect(sol?.routerModelId).not.toBe(terra?.routerModelId)
  })

  it('preserves disabled state and reason from an existing legacy setting', async () => {
    await database.insert(schema.modelSettings).values({
      modelId: 'gpt-5.6-sol',
      isActive: false,
      status: 'inactive',
      disabledReason: 'legacy maintenance',
    })
    await seedModelCatalogFromLegacy(database)

    const catalog = await getPublicCatalog(database)
    const sol = catalog.find((entry) => entry.id === 'cx/gpt-5.6-sol')
    expect(sol?.isActive).toBe(false)
    expect(sol?.disabledReason).toBe('legacy maintenance')
    expect(await getEligibleModel('gpt-5.6-sol', database)).toBeNull()
  })

  it('rejects retired, inactive, unknown and suffix-like ids before inference', async () => {
    await seedModelCatalogFromLegacy(database)
    await database
      .update(schema.modelSettings)
      .set({ status: 'retired', retiredAt: new Date(), isActive: false })
      .where(eq(schema.modelSettings.modelId, 'gh/gpt-4o'))

    for (const id of ['gh/gpt-4o', 'gpt-4o', 'cx/missing', 'sol', 'auto']) {
      expect(await getEligibleModel(id, database)).toBeNull()
    }
  })

  it('keeps retired labels for old conversations', async () => {
    await seedModelCatalogFromLegacy(database)
    await database
      .update(schema.modelSettings)
      .set({ status: 'retired', retiredAt: new Date(), isActive: false })
      .where(eq(schema.modelSettings.modelId, 'gh/gpt-4o'))

    const label = await findHistoricalModelLabel('gh/gpt-4o', database)
    expect(label).toMatchObject({
      id: 'gh/gpt-4o',
      displayName: 'GPT-4o',
      status: 'retired',
    })
  })

  it('resolves Auto only from eligible catalog candidates', async () => {
    await seedModelCatalogFromLegacy(database)
    const resolved = await resolveAutoForInference(
      { prompt: 'refactor this', credits: 100, premiumAccess: true },
      database,
    )
    expect(resolved?.routerModelId).toBe('cx/gpt-5.6-sol')
    expect(resolved?.cost).toBe(20)

    await database
      .update(schema.modelSettings)
      .set({ status: 'inactive', isActive: false })
    expect(
      await resolveAutoForInference(
        { prompt: 'refactor this', credits: 100, premiumAccess: true },
        database,
      ),
    ).toBeNull()
  })

  it('fails closed when the catalog is unavailable', async () => {
    const closedSql = postgres(connectionString, { max: 1 })
    const closedDatabase = drizzle(closedSql, { schema })
    await closedSql.end()

    await expect(getPublicCatalog(closedDatabase)).rejects.toThrow()
    await expect(
      getEligibleModel('cx/gpt-5.5', closedDatabase),
    ).rejects.toThrow()
  })

  it('resolves inference identity and cost from the catalog before provider use', async () => {
    await seedModelCatalogFromLegacy(database)

    const alias = await resolveInferenceModel(
      {
        modelId: 'gpt-5.6-sol',
        prompt: 'refactor',
        credits: 100,
        planId: 'pro',
      },
      database,
    )
    expect(alias).toMatchObject({
      modelId: 'cx/gpt-5.6-sol',
      routerModelId: 'cx/gpt-5.6-sol',
      cost: 20,
    })

    const auto = await resolveInferenceModel(
      {
        modelId: 'auto',
        prompt: 'refactor',
        credits: 100,
        planId: 'pro',
      },
      database,
    )
    expect(auto.routerModelId).toBe('cx/gpt-5.6-sol')
    expect(auto.cost).toBe(20)
  })

  it('rejects unavailable models with a typed error before inference', async () => {
    await seedModelCatalogFromLegacy(database)

    for (const modelId of ['auto', 'unknown/model', 'gpt-4o', 'sol']) {
      await expect(
        resolveInferenceModel(
          {
            modelId,
            prompt: 'refactor',
            credits: 0,
            planId: 'free',
          },
          database,
        ),
      ).rejects.toMatchObject({ code: 'ERR-003' })
    }

    await database
      .update(schema.modelSettings)
      .set({ status: 'inactive', isActive: false })
      .where(eq(schema.modelSettings.modelId, 'cx/gpt-5.5'))
    await expect(
      resolveInferenceModel(
        { modelId: 'cx/gpt-5.5', prompt: 'hi', credits: 100, planId: 'pro' },
        database,
      ),
    ).rejects.toMatchObject({ code: 'ERR-MODEL-DISABLED' })
  })
  it('excludes retired rows from the public catalog but keeps historical DTOs', async () => {
    await seedModelCatalogFromLegacy(database)
    await database
      .update(schema.modelSettings)
      .set({ status: 'retired', retiredAt: new Date(), isActive: false })
      .where(eq(schema.modelSettings.modelId, 'gh/gpt-4o'))

    const publicRows = await getPublicCatalog(database)
    expect(publicRows.some((row) => row.id === 'gh/gpt-4o')).toBe(false)

    const historicalRows = await getPublicCatalog(database, true)
    const retired = historicalRows.find((row) => row.id === 'gh/gpt-4o')
    expect(retired).toMatchObject({
      status: 'retired',
      displayName: 'GPT-4o',
    })
  })

  it('rejects two aliases that resolve to one canonical model in Compare', async () => {
    await seedModelCatalogFromLegacy(database)
    await expect(
      validateCompareModelsAvailability(
        ['gpt-5.6-sol', 'cx/gpt-5.6-sol'],
        database,
      ),
    ).rejects.toMatchObject({ code: 'ERR-003' })
    await expect(
      validateCompareModelsAvailability(
        ['cx/gpt-5.6-sol', 'cx/gpt-5.6-terra'],
        database,
      ),
    ).resolves.toBeUndefined()
  })

  it('reports orphan settings without applying them to another model', async () => {
    await seedModelCatalogFromLegacy(database)
    await database.insert(schema.modelSettings).values({
      modelId: 'retired/vendor-only-model',
      isActive: false,
      status: 'inactive',
      disabledReason: 'orphan evidence',
    })

    expect(await findOrphanModelSettings(database)).toEqual([
      'retired/vendor-only-model',
    ])
    expect(
      (await getPublicCatalog(database)).find(
        (entry) => entry.id === 'cx/gpt-5.5',
      )?.isActive,
    ).toBe(true)
  })

  it('paginates the public catalog without dropping the workspace list', async () => {
    await seedModelCatalogFromLegacy(database)
    const all = await getPublicCatalog(database)
    const firstPage = await listCatalogCore({ limit: 10 }, database)
    const secondPage = await listCatalogCore(
      { limit: 10, offset: firstPage.nextOffset ?? 0 },
      database,
    )

    expect(firstPage.items).toHaveLength(10)
    expect(firstPage.nextOffset).toBe(10)
    expect(secondPage.items).toHaveLength(10)
    expect(secondPage.nextOffset).toBe(20)
    expect(all).toHaveLength(26)
  })

  it('keeps previous-release catalog inserts valid after the new migrations', async () => {
    const rows = await sql`
      INSERT INTO model_catalog (
        id,
        router_model_id,
        display_name,
        provider,
        vendor,
        description,
        intelligence_level,
        intelligence_score,
        intelligence_bars,
        confidence,
        credit_cost_min,
        credit_cost_max,
        credit_tier,
        capabilities,
        search_aliases,
        category,
        speed_class,
        provenance
      )
      VALUES (
        'rollback/legacy-route',
        'rollback/legacy-route',
        'Rollback Legacy Route',
        'rollback',
        'Rollback',
        '',
        1,
        0,
        1,
        'low',
        0,
        0,
        'balanced',
        '{"text":true,"vision":false,"files":false,"tools":false,"reasoning":false,"structuredOutput":false}'::jsonb,
        '[]'::jsonb,
        'general',
        'unknown',
        'legacy'
      )
      RETURNING access_mode, capability_status, credit_cost_configured
    `
    expect(rows[0]).toMatchObject({
      access_mode: 'standard',
      credit_cost_configured: true,
      capability_status: {
        text: 'supported',
        vision: 'unsupported',
        reasoning: 'unsupported',
        tools: 'unsupported',
        structuredOutput: 'unsupported',
        files: 'unsupported',
      },
    })
    const entry = (await getPublicCatalog(database)).find(
      (candidate) => candidate.id === 'rollback/legacy-route',
    )
    expect(entry).toMatchObject({
      id: 'rollback/legacy-route',
      accessMode: 'auto',
      accessClass: 'standard',
      modelTier: null,
      capabilities: { text: true, vision: false },
      status: 'active',
    })
  })
})
