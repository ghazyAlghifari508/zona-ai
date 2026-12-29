/**
 * @vitest-environment node
 */
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres, { type Sql } from 'postgres'
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import * as schema from '../../src/lib/db/schema'
import { p3Manifest } from '../../src/lib/models/p3-manifest'
import { planRun, runnerVersion } from '../../src/lib/models/p3-runner'
import { suiteVersion } from '../../src/lib/models/p3-suite'
import { AppError } from '../../src/lib/utils/errors'

const connectionString = process.env.ZONA_P1_TEST_DATABASE_URL ?? ''
const describeDb = connectionString ? describe : describe.skip

const session = (role: 'user' | 'admin') => ({
  session: {
    id: `sess-${role}`,
    createdAt: new Date(),
    updatedAt: new Date(),
    userId: `user-${role}`,
    expiresAt: new Date(Date.now() + 86_400_000),
    token: `tok-${role}`,
  },
  user: {
    id: `user-${role}`,
    email: `${role}@example.com`,
    name: role,
    emailVerified: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    role,
    banned: false,
  },
})
const databaseName = 'zona_p1_admin_test'

const catalogDeps = (ids: string[]) => ({
  fetchCatalog: async () => ({
    ok: true as const,
    models: ids.map((id) => ({
      id,
      label: null,
      contextWindow: null,
      maxOutput: null,
      provider: id.split('/')[0] ?? null,
    })),
    httpStatus: 200,
  }),
  lookupExisting: async () => null,
})

const rootConnectionString = () => {
  const url = new URL(connectionString)
  url.pathname = '/postgres'
  return url.toString()
}

const isolatedConnectionString = () => {
  const url = new URL(connectionString)
  url.pathname = `/${databaseName}`
  return url.toString()
}

describeDb('Admin model availability on isolated PostgreSQL', () => {
  let sql: Sql
  let database: ReturnType<typeof drizzle<typeof schema>>
  let auth: typeof import('../../src/lib/auth/auth')
  let adminModels: typeof import('../../src/server/core/admin-models')
  let catalog: typeof import('../../src/server/core/model-catalog')
  let compareCore: typeof import('../../src/server/core/compare')
  let functionsModule: typeof import('../../src/server/functions/admin-models')
  let discoveryCore: typeof import('../../src/server/core/model-discovery')
  let transferCore: typeof import('../../src/server/core/model-transfer')

  beforeAll(async () => {
    const root = postgres(rootConnectionString(), { max: 1 })
    try {
      await root`DROP DATABASE IF EXISTS zona_p1_admin_test WITH (FORCE)`
      await root`CREATE DATABASE zona_p1_admin_test`
    } finally {
      await root.end()
    }
    process.env.DATABASE_URL = isolatedConnectionString().replace(
      /^postgres:\/\//,
      'postgresql://',
    )
    sql = postgres(isolatedConnectionString(), { max: 1 })
    database = drizzle(sql, { schema })
    await migrate(database, {
      migrationsFolder: path.resolve(process.cwd(), 'src/lib/db/migrations'),
    })

    auth = await import('../../src/lib/auth/auth')
    adminModels = await import('../../src/server/core/admin-models')
    catalog = await import('../../src/server/core/model-catalog')
    compareCore = await import('../../src/server/core/compare')
    functionsModule = await import('../../src/server/functions/admin-models')
    discoveryCore = await import('../../src/server/core/model-discovery')
    transferCore = await import('../../src/server/core/model-transfer')
  }, 30_000)

  beforeEach(async () => {
    await sql`TRUNCATE audit_logs, model_aliases, model_catalog, model_settings CASCADE`
    await catalog.seedModelCatalogFromLegacy(database)
    await database
      .insert(schema.users)
      .values([
        {
          id: 'user-admin',
          email: 'admin@example.com',
          name: 'admin',
          role: 'admin',
        },
        {
          id: 'user-user',
          email: 'user@example.com',
          name: 'user',
          role: 'user',
        },
      ])
      .onConflictDoNothing()
    vi.restoreAllMocks()
  })

  afterAll(async () => {
    await sql?.end()
    const root = postgres(rootConnectionString(), { max: 1 })
    try {
      await root`DROP DATABASE IF EXISTS zona_p1_admin_test WITH (FORCE)`
    } finally {
      await root.end()
    }
  })

  it('reports catalog status from the database, not a process cache', async () => {
    expect((await catalog.getEligibleModel('cx/gpt-5.6-terra'))?.id).toBe(
      'cx/gpt-5.6-terra',
    )

    await database
      .update(schema.modelSettings)
      .set({
        isActive: false,
        status: 'inactive',
        disabledReason: 'Maintenance',
      })
      .where(eq(schema.modelSettings.modelId, 'cx/gpt-5.6-terra'))
    catalog.invalidateCatalogCache()

    expect(await catalog.getEligibleModel('cx/gpt-5.6-terra')).toBeNull()
    expect(await catalog.getEligibleModel('gpt-5.6-terra')).toBeNull()
    expect(
      (await catalog.getPublicCatalog()).find(
        (entry) => entry.id === 'cx/gpt-5.6-terra',
      )?.disabledReason,
    ).toBe('Maintenance')
  })

  it('rejects non-admin updates before touching the catalog', async () => {
    vi.spyOn(auth.auth.api, 'getSession').mockResolvedValueOnce(session('user'))
    const request = new Request('http://localhost:3000/api/admin/models')

    await expect(
      adminModels.updateModelAvailabilityCore({
        modelId: 'cx/gpt-5.6-terra',
        isActive: false,
        request,
      }),
    ).rejects.toBeInstanceOf(AppError)

    expect(await catalog.getEligibleModel('cx/gpt-5.6-terra')).not.toBeNull()
  })

  it('persists admin disable/enable with audit rows and invalidates the catalog', async () => {
    const request = new Request('http://localhost:3000/api/admin/models')
    vi.spyOn(auth.auth.api, 'getSession').mockResolvedValue(session('admin'))

    const disabled = await adminModels.updateModelAvailabilityCore({
      modelId: 'cx/gpt-5.6-terra',
      isActive: false,
      disabledReason: 'Emergency maintenance',
      request,
    })
    expect(disabled).toMatchObject({
      success: true,
      modelId: 'cx/gpt-5.6-terra',
      isActive: false,
    })
    expect(await catalog.getEligibleModel('cx/gpt-5.6-terra')).toBeNull()

    const auditRows = await database.select().from(schema.auditLogs)
    expect(auditRows).toMatchObject([
      {
        adminId: 'user-admin',
        action: 'model.disable',
        targetId: 'cx/gpt-5.6-terra',
        targetType: 'model',
      },
    ])

    const enabled = await adminModels.updateModelAvailabilityCore({
      modelId: 'cx/gpt-5.6-sol',
      isActive: true,
      request,
    })
    expect(enabled.isActive).toBe(true)
    expect(await catalog.getEligibleModel('gpt-5.6-sol')).not.toBeNull()
  })

  it('fails Compare validation when an admin-disabled model is selected', async () => {
    vi.spyOn(auth.auth.api, 'getSession').mockResolvedValue(session('admin'))
    const request = new Request('http://localhost:3000/api/admin/models')
    await adminModels.updateModelAvailabilityCore({
      modelId: 'cx/gpt-5.6-sol',
      isActive: false,
      disabledReason: 'Maintenance',
      request,
    })

    await expect(
      compareCore.validateCompareModelsAvailability([
        'ag/gemini-3.7-flash-high',
        'cx/gpt-5.6-sol',
      ]),
    ).rejects.toMatchObject({ code: 'ERR-MODEL-DISABLED' })
  })

  it('validates the admin update schema at the server boundary', () => {
    const valid = functionsModule.updateModelAvailabilitySchema.safeParse({
      modelId: 'cx/gpt-5.6-sol',
      isActive: false,
      disabledReason: 'Upgrading cluster',
    })
    expect(valid.success).toBe(true)

    const invalid = functionsModule.updateModelAvailabilitySchema.safeParse({
      modelId: '',
      isActive: 'not-a-boolean',
    })
    expect(invalid.success).toBe(false)
  })

  it('migration 0019 preserves legacy data and backfills admin status', async () => {
    await sql`DROP TABLE IF EXISTS model_aliases CASCADE`
    await sql`DROP TABLE IF EXISTS model_catalog CASCADE`
    await sql`ALTER TABLE model_settings DROP COLUMN IF EXISTS status CASCADE`
    await sql`ALTER TABLE model_settings DROP COLUMN IF EXISTS retired_at`
    await sql`ALTER TABLE model_settings DROP COLUMN IF EXISTS last_checked_at`

    await sql`UPDATE users SET credits = 777 WHERE id = 'user-admin'`
    await sql`UPDATE model_settings SET is_active = false, disabled_reason = 'legacy maintenance', updated_by = 'user-admin' WHERE model_id = 'cx/gpt-5.6-terra'`
    const [conversation] = await sql<{
      id: string
    }>`INSERT INTO conversations (user_id, title, model_id) VALUES ('user-admin', 'Legacy chat', 'cx/gpt-5.6-terra') RETURNING id`
    await sql`INSERT INTO messages (conversation_id, role, content) VALUES (${conversation?.id}, 'user', 'legacy message')`
    await sql`INSERT INTO artifacts (user_id, conversation_id, kind, title) VALUES ('user-admin', ${conversation?.id}, 'prd', 'Legacy artifact')`
    await sql`INSERT INTO credit_transactions (user_id, amount, type, model_id, balance_after) VALUES ('user-admin', -15, 'generation', 'cx/gpt-5.6-terra', 777)`
    await sql`INSERT INTO audit_logs (admin_id, admin_email, action, target_id, target_type) VALUES ('user-admin', 'admin@example.com', 'model.disable', 'cx/gpt-5.6-terra', 'model')`

    const migration = readFileSync(
      path.resolve(
        process.cwd(),
        'src/lib/db/migrations/0019_model_catalog.sql',
      ),
      'utf8',
    )
    await sql.unsafe(migration.replaceAll('--> statement-breakpoint', ''))
    const canonicalMigration = readFileSync(
      path.resolve(
        process.cwd(),
        'src/lib/db/migrations/0034_m1_dynamic_model_registry.sql',
      ),
      'utf8',
    )
    await sql.unsafe(
      canonicalMigration.replaceAll('--> statement-breakpoint', ''),
    )

    const [user] = await sql<{
      credits: number
    }>`SELECT credits FROM users WHERE id = 'user-admin'`
    const [storedConversation] = await sql<{
      title: string
    }>`SELECT title FROM conversations WHERE id = ${conversation?.id}`
    const [messageCount] = await sql<{
      value: number
    }>`SELECT count(*)::int AS value FROM messages`
    const [artifactCount] = await sql<{
      value: number
    }>`SELECT count(*)::int AS value FROM artifacts`
    const [creditCount] = await sql<{
      value: number
    }>`SELECT count(*)::int AS value FROM credit_transactions`
    const [auditCount] = await sql<{
      value: number
    }>`SELECT count(*)::int AS value FROM audit_logs`
    const [setting] = await sql<{
      status: string
      disabled_reason: string | null
    }>`SELECT status, disabled_reason FROM model_settings WHERE model_id = 'cx/gpt-5.6-terra'`

    expect(user?.credits).toBe(777)
    expect(storedConversation?.title).toBe('Legacy chat')
    expect(messageCount?.value).toBe(1)
    expect(artifactCount?.value).toBe(1)
    expect(creditCount?.value).toBe(1)
    expect(auditCount?.value).toBe(1)
    expect(setting).toMatchObject({
      status: 'inactive',
      disabled_reason: 'legacy maintenance',
    })

    expect(await catalog.seedModelCatalogFromLegacy(database)).toEqual({
      catalogRows: 26,
      aliasRows: 2,
    })
    expect(await catalog.seedModelCatalogFromLegacy(database)).toEqual({
      catalogRows: 26,
      aliasRows: 2,
    })
    expect(
      await catalog.getEligibleModel('cx/gpt-5.6-terra', database),
    ).toBeNull()
  })

  it('imports an exact route as a disabled draft without inventing classification', async () => {
    vi.spyOn(auth.auth.api, 'getSession').mockResolvedValue(session('admin'))
    const result = await adminModels.importAdminModelCore({
      request: new Request('http://localhost:3000/api/admin/models'),
      deps: catalogDeps(['custom/route:free']),
      input: {
        modelId: 'custom/route:free',
        displayName: 'Custom Route',
        vendor: 'Custom',
        provider: 'custom',
        description: 'Route available on the configured gateway',
        searchAliases: ['custom'],
        contextWindow: null,
        isActive: false,
      },
    })

    expect(result).toMatchObject({
      success: true,
      modelId: 'custom/route:free',
      status: 'inactive',
      evaluationStatus: 'pending',
    })
    const entry = (await catalog.getPublicCatalog(undefined, true)).find(
      (item) => item.id === 'custom/route:free',
    )
    expect(entry?.creditCost).toBeNull()
    expect(entry?.modelTier).toBeNull()
    expect(entry?.accessClass).toBeNull()
    expect(entry?.metadata.contextWindow).toBeNull()
    expect(await catalog.getEligibleModel('custom/route:free')).toBeNull()
    const auditRows = await database.select().from(schema.auditLogs)
    expect(auditRows).toMatchObject([
      {
        action: 'model.create',
        targetId: 'custom/route:free',
        adminId: 'user-admin',
      },
    ])
  })

  it('rejects duplicate exact routes and keeps same-basename routes distinct', async () => {
    vi.spyOn(auth.auth.api, 'getSession').mockResolvedValue(session('admin'))
    const request = new Request('http://localhost:3000/api/admin/models')
    const input = {
      displayName: 'DeepSeek Route',
      vendor: 'DeepSeek',
      provider: 'cx',
      description: 'Route on the gateway',
      searchAliases: [],
    }
    const deps = catalogDeps(['cx/deepseek-chat', 'cx/deepseek-reasoner'])
    await adminModels.importAdminModelCore({
      request,
      deps,
      input: { ...input, modelId: 'cx/deepseek-chat', isActive: false },
    })
    await adminModels.importAdminModelCore({
      request,
      deps,
      input: { ...input, modelId: 'cx/deepseek-reasoner', isActive: false },
    })

    await expect(
      adminModels.importAdminModelCore({
        request,
        deps,
        input: { ...input, modelId: ' cx/deepseek-chat ' },
      }),
    ).rejects.toMatchObject({ code: 'ERR-MODEL-DUPLICATE' })
    expect(
      (await catalog.getPublicCatalog(undefined, true)).filter((item) =>
        item.id.startsWith('cx/deepseek'),
      ),
    ).toHaveLength(2)
    const auditRows = await database.select().from(schema.auditLogs)
    expect(auditRows).toHaveLength(2)
  })

  it('denies every admin mutation for non-admin sessions', async () => {
    vi.spyOn(auth.auth.api, 'getSession').mockResolvedValue(session('user'))
    const request = new Request('http://localhost:3000/api/admin/models')
    await expect(
      adminModels.importAdminModelCore({
        request,
        input: {
          modelId: 'custom/route:free',
          displayName: 'Custom',
          vendor: 'Custom',
          provider: 'custom',
          description: '',
          searchAliases: [],
        },
      }),
    ).rejects.toBeInstanceOf(AppError)
    await expect(
      adminModels.updateAdminModelCore({
        request,
        input: {
          modelId: 'cx/gpt-5.6-sol',
          displayName: 'Renamed',
          vendor: 'OpenAI',
          provider: 'codex',
          description: '',
          searchAliases: [],
        },
      }),
    ).rejects.toBeInstanceOf(AppError)
    await expect(
      adminModels.retireAdminModelCore({
        request,
        modelId: 'cx/gpt-5.6-sol',
      }),
    ).rejects.toBeInstanceOf(AppError)
    expect(await database.select().from(schema.auditLogs)).toHaveLength(0)
  })

  it('retires a model without deleting history, and reimports it without duplication', async () => {
    vi.spyOn(auth.auth.api, 'getSession').mockResolvedValue(session('admin'))
    const request = new Request('http://localhost:3000/api/admin/models')
    const retired = await adminModels.retireAdminModelCore({
      request,
      modelId: 'cx/gpt-5.6-sol',
    })
    expect(retired.status).toBe('retired')
    expect(
      (await catalog.getPublicCatalog()).some(
        (item) => item.id === 'cx/gpt-5.6-sol',
      ),
    ).toBe(false)
    expect(
      await catalog.findHistoricalModelLabel('cx/gpt-5.6-sol'),
    ).toMatchObject({ status: 'retired' })
    expect(await catalog.getEligibleModel('cx/gpt-5.6-sol')).toBeNull()

    await expect(
      adminModels.retireAdminModelCore({ request, modelId: 'auto' }),
    ).rejects.toMatchObject({ code: 'ERR-MODEL-RESERVED' })

    const restored = await adminModels.importAdminModelCore({
      request,
      deps: catalogDeps(['cx/gpt-5.6-sol']),
      input: {
        modelId: 'cx/gpt-5.6-sol',
        displayName: 'GPT 5.6 Sol',
        vendor: 'OpenAI',
        provider: 'codex',
        description: 'Restored route',
        searchAliases: [],
        reimport: true,
      },
    })
    expect(restored.modelId).toBe('cx/gpt-5.6-sol')
    expect(
      (await catalog.getPublicCatalog(undefined, true)).filter(
        (item) => item.id === 'cx/gpt-5.6-sol',
      ),
    ).toHaveLength(1)
  })

  it('updates editable metadata only and audits both before and after', async () => {
    vi.spyOn(auth.auth.api, 'getSession').mockResolvedValue(session('admin'))
    await adminModels.updateAdminModelCore({
      request: new Request('http://localhost:3000/api/admin/models'),
      input: {
        modelId: 'cx/gpt-5.6-sol',
        displayName: 'Sol renamed',
        vendor: 'OpenAI',
        provider: 'codex',
        description: 'Updated by admin',
        searchAliases: ['sol'],
      },
    })
    const entry = (await catalog.getPublicCatalog()).find(
      (item) => item.id === 'cx/gpt-5.6-sol',
    )
    expect(entry).toMatchObject({
      displayName: 'Sol renamed',
      routerModelId: 'cx/gpt-5.6-sol',
      evaluationStatus: 'legacy',
    })
    const [auditRow] = await database.select().from(schema.auditLogs)
    expect(auditRow).toMatchObject({ action: 'model.update' })
    const metadata = auditRow?.metadata
    expect(
      metadata && typeof metadata === 'object' && 'before' in metadata,
    ).toBe(true)
  })

  it('records an honest connection test without changing availability or rating', async () => {
    vi.spyOn(auth.auth.api, 'getSession').mockResolvedValue(session('admin'))
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input).endsWith('/models')) {
        return new Response(
          JSON.stringify({
            data: [{ id: 'cx/gpt-5.6-sol', owned_by: 'codex' }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }
      return new Response(
        JSON.stringify({
          model: 'cx/gpt-5.6-sol',
          choices: [{ message: { role: 'assistant', content: 'ok' } }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    })

    const result = await adminModels.probeAdminModelCore({
      request: new Request('http://localhost:3000/api/admin/models'),
      modelId: 'cx/gpt-5.6-sol',
    })
    expect(result.outcome).toBe('valid')
    expect(result.listed).toBe(true)
    const [auditRow] = await database.select().from(schema.auditLogs)
    expect(auditRow).toMatchObject({
      action: 'model.connection_test',
      targetId: 'cx/gpt-5.6-sol',
    })
    expect(JSON.stringify(auditRow?.metadata ?? {})).not.toContain('apiKey')
    expect(await catalog.getEligibleModel('cx/gpt-5.6-sol')).not.toBeNull()
    expect(
      (await catalog.getPublicCatalog()).find(
        (item) => item.id === 'cx/gpt-5.6-sol',
      )?.evaluationStatus,
    ).toBe('legacy')
  })

  it('rejects activation when automatic classification cannot resolve', async () => {
    vi.spyOn(auth.auth.api, 'getSession').mockResolvedValue(session('admin'))
    const request = new Request('http://localhost:3000/api/admin/models')
    await adminModels.importAdminModelCore({
      request,
      deps: catalogDeps(['custom/route:free']),
      input: {
        modelId: 'custom/route:free',
        displayName: 'Custom Route',
        vendor: 'Custom',
        provider: 'custom',
        description: '',
        searchAliases: [],
        isActive: false,
      },
    })

    await expect(
      adminModels.updateModelAvailabilityCore({
        request,
        modelId: 'custom/route:free',
        isActive: true,
      }),
    ).rejects.toMatchObject({ code: 'ERR-MODEL-CONFIG' })
    expect(await database.select().from(schema.auditLogs)).toHaveLength(1)
  })

  it('publishes an imported model only through guarded evaluation evidence', async () => {
    vi.spyOn(auth.auth.api, 'getSession').mockResolvedValue(session('admin'))
    const request = new Request('http://localhost:3000/api/admin/models')
    await adminModels.importAdminModelCore({
      request,
      deps: catalogDeps(['custom/route:paid']),
      input: {
        modelId: 'custom/route:paid',
        displayName: 'Custom Paid',
        vendor: 'Custom',
        provider: 'custom',
        description: '',
        searchAliases: [],
        intelligenceIndex: 45,
        isActive: false,
      },
    })
    expect(await catalog.getEligibleModel('custom/route:paid')).toBeNull()

    const modelId = 'custom/route:paid'
    const run = `fixture-${randomUUID()}`
    const dir = path.join('test-results', 'p3', run)
    const input = { request, modelId, run }
    await expect(
      adminModels.publishAdminModelCore(input),
    ).rejects.toMatchObject({ code: 'ERR-MODEL-EVIDENCE' })
    const frozen = {
      runnerVersion,
      suiteVersion,
      seed: 12,
      routes: [modelId],
    }
    const hash = createHash('sha256')
      .update(JSON.stringify(frozen))
      .digest('hex')
    mkdirSync(dir, { recursive: true })
    try {
      writeFileSync(
        path.join(dir, 'manifest.json'),
        JSON.stringify({ hash, ...frozen }),
      )
      const evidence = planRun([modelId], 12).map((job) =>
        JSON.stringify({
          key: job.key,
          route: modelId,
          identity: modelId,
          state: 'valid',
          finish: 'stop',
          fixtureHash: job.hash,
          at: new Date().toISOString(),
          raw: JSON.stringify(
            job.id.endsWith(':control') ? null : job.expected,
          ),
        }),
      )
      writeFileSync(
        path.join(dir, 'attempts.jsonl'),
        evidence.slice(1).join('\n'),
      )
      await expect(
        adminModels.publishAdminModelCore(input),
      ).rejects.toMatchObject({ code: 'ERR-MODEL-EVIDENCE' })
      expect(await catalog.getEligibleModel(modelId)).toBeNull()
      writeFileSync(path.join(dir, 'attempts.jsonl'), evidence.join('\n'))
      expect(
        (await adminModels.publishAdminModelCore(input)).evaluationStatus,
      ).toBe('verified')
      expect(
        (await adminModels.publishAdminModelCore(input)).evaluationStatus,
      ).toBe('verified')
      expect(await catalog.getEligibleModel(modelId)).toMatchObject({
        routerModelId: modelId,
        modelTier: 'premium',
        creditCost: 20,
        visionStatus: 'supported',
      })
      expect(
        (await catalog.getPublicCatalog()).find((item) => item.id === modelId)
          ?.creditCost,
      ).toBe(20)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
    const rows = await database.select().from(schema.auditLogs)
    expect(rows.map((row) => row.action)).toEqual([
      'model.create',
      'model.update',
    ])
  })

  it('stages pending routes and retires only the approved set after publication', async () => {
    vi.spyOn(auth.auth.api, 'getSession').mockResolvedValue(session('admin'))
    const request = new Request('http://localhost:3000/api/admin/models')
    const pending = p3Manifest.added[0].routerModelId
    expect(
      await adminModels.stageP3CatalogCore(
        request,
        catalogDeps(p3Manifest.added.map((entry) => entry.routerModelId)),
      ),
    ).toEqual({
      missing: [],
      drift: [],
      conflicts: [],
    })
    expect(await catalog.getEligibleModel(pending)).toBeNull()
    await expect(
      adminModels.cutoverP3CatalogCore(request, p3Manifest.version),
    ).rejects.toThrow('No verified active new route')
    await adminModels.updateAdminModelCore({
      request,
      input: { modelId: pending, intelligenceIndex: 35, isActive: false },
    })
    const run = `fixture-${randomUUID()}`
    const dir = path.join('test-results', 'p3', run)
    const frozen = {
      runnerVersion,
      suiteVersion,
      seed: 12,
      routes: [pending],
    }
    mkdirSync(dir, { recursive: true })
    try {
      const hash = createHash('sha256')
        .update(JSON.stringify(frozen))
        .digest('hex')
      writeFileSync(
        path.join(dir, 'manifest.json'),
        JSON.stringify({ hash, ...frozen }),
      )
      writeFileSync(
        path.join(dir, 'attempts.jsonl'),
        planRun([pending], 12)
          .map((job) =>
            JSON.stringify({
              key: job.key,
              route: pending,
              identity: pending,
              state: 'valid',
              finish: 'stop',
              fixtureHash: job.hash,
              at: new Date().toISOString(),
              raw: JSON.stringify(
                job.kind === 'text' || job.id.endsWith(':control')
                  ? null
                  : job.expected,
              ),
            }),
          )
          .join('\n'),
      )
      await adminModels.publishAdminModelCore({
        request,
        modelId: pending,
        run,
      })
      const cutover = await adminModels.cutoverP3CatalogCore(
        request,
        p3Manifest.version,
      )
      expect(cutover.final).toHaveLength(18)
      expect(new Set(cutover.retired)).toEqual(
        new Set(p3Manifest.retire.map((row) => row.routerModelId)),
      )
      for (const id of p3Manifest.retained)
        expect(await catalog.findHistoricalModelLabel(id)).toMatchObject({
          id,
          routerModelId: id,
        })
      expect(await catalog.getEligibleModel('gpt-5.6-sol')).toBeNull()
      expect(
        await catalog.getEligibleModel('atria/Atria-Dawn-Preview'),
      ).toBeNull()
      expect(
        await catalog.findHistoricalModelLabel('atria/Atria-Dawn-Preview'),
      ).toMatchObject({ status: 'retired' })
      expect(
        await catalog.findHistoricalModelLabel('gpt-5.6-sol'),
      ).toMatchObject({ status: 'retired' })
      expect(await catalog.resolveTitleModel()).toBe(pending)
      expect(
        await catalog.resolveAutoForInference({ prompt: 'Hello', credits: 4 }),
      ).toBeNull()
      expect(
        await catalog.resolveAutoForInference({ prompt: 'Hello', credits: 5 }),
      ).toMatchObject({ routerModelId: 'gh/gpt-4.1', cost: 5 })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('returns typed discovery outcomes without treating upstream failures as missing models', async () => {
    vi.spyOn(auth.auth.api, 'getSession').mockResolvedValue(session('admin'))
    const request = new Request('http://localhost:3000/api/admin/models')
    const model = {
      id: 'gcli/grok-4.7',
      label: null,
      contextWindow: 256000,
      maxOutput: 500000,
      provider: 'gcli',
    }
    const found = await discoveryCore.checkModelDiscoveryCore(
      { request, modelId: ' gcli/grok-4.7 ' },
      {
        fetchCatalog: async () => ({
          ok: true,
          models: [model],
          httpStatus: 200,
        }),
      },
    )
    expect(found.outcome).toBe('found')
    expect(found.modelId).toBe('gcli/grok-4.7')
    expect(found.suggestion).toMatchObject({
      displayName: 'Grok 4.7',
      provider: 'gcli',
      vendor: 'xAI',
      iconKey: 'xai',
      contextWindow: 256000,
    })

    const already = await discoveryCore.checkModelDiscoveryCore(
      { request, modelId: 'cx/gpt-5.6-sol' },
      {
        fetchCatalog: async () => ({
          ok: true,
          models: [
            {
              id: 'cx/gpt-5.6-sol',
              label: null,
              contextWindow: null,
              maxOutput: null,
              provider: 'codex',
            },
          ],
          httpStatus: 200,
        }),
      },
    )
    expect(already.outcome).toBe('already_registered')
    expect(already.existing?.routerModelId).toBe('cx/gpt-5.6-sol')

    const missing = await discoveryCore.checkModelDiscoveryCore(
      { request, modelId: 'absent/model' },
      {
        fetchCatalog: async () => ({
          ok: true,
          models: [model],
          httpStatus: 200,
        }),
      },
    )
    expect(missing.outcome).toBe('not_found')

    for (const [kind, expected] of [
      ['connection_unavailable', 'connection_unavailable'],
      ['auth_failure', 'auth_failure'],
      ['timeout', 'timeout'],
      ['invalid_response', 'invalid_response'],
      ['discovery_unavailable', 'discovery_unavailable'],
    ] as const) {
      const result = await discoveryCore.checkModelDiscoveryCore(
        { request, modelId: 'gcli/grok-4.7' },
        {
          fetchCatalog: async () => ({
            ok: false,
            kind,
            httpStatus: null,
          }),
        },
      )
      expect(result.outcome).toBe(expected)
      expect(result.message).not.toBe(
        'Model tidak ditemukan di katalog 9Router.',
      )
    }

    let called = false
    const invalid = await discoveryCore.checkModelDiscoveryCore(
      { request, modelId: 'https://evil.example/model' },
      {
        fetchCatalog: async () => {
          called = true
          return { ok: true, models: [], httpStatus: 200 }
        },
      },
    )
    expect(invalid.outcome).toBe('invalid_model_id')
    expect(called).toBe(false)
  })

  it('rejects registration when server-side discovery is missing or unavailable', async () => {
    vi.spyOn(auth.auth.api, 'getSession').mockResolvedValue(session('admin'))
    const request = new Request('http://localhost:3000/api/admin/models')
    const input = {
      modelId: 'custom/missing:free',
      displayName: 'Missing',
      vendor: 'Custom',
      provider: 'custom',
      description: '',
      searchAliases: [],
      isActive: false,
    }
    await expect(
      adminModels.importAdminModelCore({
        request,
        deps: catalogDeps([]),
        input,
      }),
    ).rejects.toMatchObject({ code: 'ERR-MODEL-NOT-FOUND' })
    await expect(
      adminModels.importAdminModelCore({
        request,
        deps: {
          fetchCatalog: async () => ({
            ok: false,
            kind: 'connection_unavailable',
            httpStatus: null,
          }),
        },
        input,
      }),
    ).rejects.toMatchObject({ code: 'ERR-MODEL-DISCOVERY-UNAVAILABLE' })
    expect(
      await catalog.findHistoricalModelLabel('custom/missing:free'),
    ).toBeNull()
  })

  it('registers, edits, disables and archives a dynamic model with canonical metadata', async () => {
    vi.spyOn(auth.auth.api, 'getSession').mockResolvedValue(session('admin'))
    const request = new Request('http://localhost:3000/api/admin/models')
    const deps = catalogDeps(['gcli/grok-4.7'])
    const imported = await adminModels.importAdminModelCore({
      request,
      deps,
      input: {
        modelId: 'gcli/grok-4.7',
        displayName: 'Grok 4.7',
        vendor: 'xAI',
        provider: 'gcli',
        description: 'Dynamic route',
        searchAliases: ['grok'],
        iconKey: 'xai',
        intelligenceIndex: 45.5,
        capabilities: {
          text: 'supported',
          vision: 'supported',
          reasoning: 'supported',
          tools: 'supported',
          structuredOutput: 'supported',
        },
        isActive: true,
      },
    })
    expect(imported).toMatchObject({
      success: true,
      modelId: 'gcli/grok-4.7',
      status: 'active',
      evaluationStatus: 'pending',
    })
    const enabled = await catalog.getEligibleModel('gcli/grok-4.7')
    expect(enabled).toMatchObject({
      displayName: 'Grok 4.7',
      iconKey: 'xai',
      intelligenceIndex: 45.5,
      intelligenceBars: 4,
      modelTier: 'premium',
      accessMode: 'auto',
      accessClass: 'premium',
      creditCost: 20,
    })
    expect(enabled?.capabilities.vision).toBe(true)

    await adminModels.updateAdminModelCore({
      request,
      input: {
        modelId: 'gcli/grok-4.7',
        displayName: 'Grok 4.7 Mini',
        iconKey: 'openai',
        intelligenceIndex: 12.2,
        capabilities: {
          vision: 'unsupported',
          tools: 'unknown',
        },
        isActive: true,
      },
    })
    const updated = await catalog.getEligibleModel('gcli/grok-4.7')
    expect(updated).toMatchObject({
      displayName: 'Grok 4.7 Mini',
      iconKey: 'openai',
      intelligenceIndex: 12.2,
      intelligenceBars: 1,
      modelTier: 'basic',
      accessClass: 'standard',
      creditCost: 3,
    })
    expect(updated?.capabilities.vision).toBe(false)
    expect(updated?.capabilityStatus.tools).toBe('unknown')

    const disabled = await adminModels.updateModelAvailabilityCore({
      request,
      modelId: 'gcli/grok-4.7',
      isActive: false,
      disabledReason: 'Maintenance',
    })
    expect(disabled.isActive).toBe(false)
    expect(await catalog.getEligibleModel('gcli/grok-4.7')).toBeNull()
    expect(
      await catalog.findHistoricalModelLabel('gcli/grok-4.7'),
    ).toMatchObject({ displayName: 'Grok 4.7 Mini', status: 'inactive' })

    await adminModels.updateModelAvailabilityCore({
      request,
      modelId: 'gcli/grok-4.7',
      isActive: true,
    })
    expect(await catalog.getEligibleModel('gcli/grok-4.7')).not.toBeNull()

    await adminModels.retireAdminModelCore({
      request,
      modelId: 'gcli/grok-4.7',
    })
    expect(await catalog.getEligibleModel('gcli/grok-4.7')).toBeNull()
    expect(
      await catalog.findHistoricalModelLabel('gcli/grok-4.7'),
    ).toMatchObject({ displayName: 'Grok 4.7 Mini', status: 'retired' })
  })

  it('exports only portable configuration and imports atomically with preview and conflict handling', async () => {
    vi.spyOn(auth.auth.api, 'getSession').mockResolvedValue(session('admin'))
    const request = new Request('http://localhost:3000/api/admin/models')
    const exported = await transferCore.exportAdminModelsCore({ request })
    expect(exported.format).toBe('zonallm-models')
    expect(exported.version).toBe(1)
    expect(
      exported.models.some((model) => model.upstreamModelId === 'auto'),
    ).toBe(false)
    expect(
      exported.models.some(
        (model) => model.upstreamModelId === 'cx/gpt-5.6-sol',
      ),
    ).toBe(true)
    const serialized = JSON.stringify(exported)
    expect(serialized).not.toContain('apiKey')
    expect(serialized).not.toContain('NINE_ROUTER')

    const existing = exported.models.find(
      (model) => model.upstreamModelId === 'cx/gpt-5.6-sol',
    )
    if (!existing) throw new Error('Expected seeded model in export')
    const newModel = {
      upstreamModelId: 'custom/new:free',
      displayName: 'New Route',
      provider: 'custom',
      vendor: 'Custom',
      description: 'Imported route',
      searchAliases: [],
      iconKey: null,
      intelligenceIndex: 48,
      benchmark: { sourceUrl: null, version: null, verifiedAt: null },
      accessMode: 'auto' as const,
      capabilities: {
        text: 'supported' as const,
        vision: 'unknown' as const,
        reasoning: 'unknown' as const,
        tools: 'unknown' as const,
        structuredOutput: 'unknown' as const,
        files: 'unknown' as const,
      },
      enabled: true,
      creditCost: 6,
      contextWindow: null,
      maxOutput: null,
      routingPriority: 0,
      routingProfile: 'general' as const,
    }
    const document = {
      format: 'zonallm-models' as const,
      version: 1 as const,
      exportedAt: new Date().toISOString(),
      models: [{ ...existing, displayName: 'GPT 5.6 Sol Updated' }, newModel],
    }
    const content = JSON.stringify(document)
    const fetchOnlyExisting = async () => ({
      ok: true as const,
      models: [
        {
          id: 'cx/gpt-5.6-sol',
          label: null,
          contextWindow: null,
          maxOutput: null,
          provider: 'codex',
        },
      ],
      httpStatus: 200,
    })

    const preview = await transferCore.previewModelImportCore(
      { request, content },
      { fetchCatalog: fetchOnlyExisting },
    )
    expect(preview.counts).toMatchObject({
      total: 2,
      create: 1,
      update: 1,
      unchanged: 0,
      unavailable: 1,
      blockedActivation: 2,
    })
    const newPreview = preview.records.find(
      (record) => record.upstreamModelId === 'custom/new:free',
    )
    expect(newPreview).toMatchObject({
      action: 'create',
      availability: 'absent',
      willEnable: false,
      willSaveDisabled: true,
    })

    const firstApply = await transferCore.applyModelImportCore(
      {
        request,
        content,
        mode: 'add_missing',
        allowDisabledFallback: false,
      },
      { fetchCatalog: fetchOnlyExisting },
    )
    expect(firstApply).toMatchObject({
      created: 0,
      updated: 0,
      skipped: 2,
      savedDisabled: 0,
    })
    expect(
      (await catalog.getPublicCatalog()).find(
        (entry) => entry.id === 'cx/gpt-5.6-sol',
      )?.displayName,
    ).toBe('GPT 5.6 Sol')
    expect(await catalog.findHistoricalModelLabel('custom/new:free')).toBeNull()

    const fetchBoth = async () => ({
      ok: true as const,
      models: [
        {
          id: 'cx/gpt-5.6-sol',
          label: null,
          contextWindow: null,
          maxOutput: null,
          provider: 'codex',
        },
        {
          id: 'custom/new:free',
          label: null,
          contextWindow: null,
          maxOutput: null,
          provider: 'custom',
        },
      ],
      httpStatus: 200,
    })
    const secondApply = await transferCore.applyModelImportCore(
      {
        request,
        content,
        mode: 'add_and_update',
        allowDisabledFallback: false,
      },
      { fetchCatalog: fetchBoth },
    )
    expect(secondApply).toMatchObject({
      created: 1,
      updated: 0,
      skipped: 1,
    })
    expect(
      (await catalog.getPublicCatalog()).find(
        (entry) => entry.id === 'cx/gpt-5.6-sol',
      )?.displayName,
    ).toBe('GPT 5.6 Sol')
    const scoredExisting = {
      ...existing,
      displayName: 'GPT 5.6 Sol Final',
      intelligenceIndex: 35,
    }
    expect(await catalog.getEligibleModel('custom/new:free')).toMatchObject({
      displayName: 'New Route',
      modelTier: 'premium',
      accessClass: 'premium',
      intelligenceBars: 4,
      creditCost: 20,
    })

    const updateDoc = {
      ...document,
      models: [scoredExisting, { ...newModel, displayName: 'New Route Final' }],
    }
    const updated = await transferCore.applyModelImportCore(
      {
        request,
        content: JSON.stringify(updateDoc),
        mode: 'add_and_update',
        allowDisabledFallback: false,
      },
      { fetchCatalog: fetchBoth },
    )
    expect(updated).toMatchObject({ created: 0, updated: 2, skipped: 0 })
    expect(
      (await catalog.getPublicCatalog()).find(
        (entry) => entry.id === 'cx/gpt-5.6-sol',
      )?.displayName,
    ).toBe('GPT 5.6 Sol Final')
    const importedNew =
      await catalog.findHistoricalModelLabel('custom/new:free')
    expect(importedNew?.displayName).toBe('New Route Final')

    const disableDoc = JSON.stringify({
      ...updateDoc,
      models: [
        scoredExisting,
        {
          ...newModel,
          displayName: 'New Route Final',
          enabled: false,
        },
      ],
    })
    const disabledImport = await transferCore.applyModelImportCore(
      {
        request,
        content: disableDoc,
        mode: 'add_and_update',
        allowDisabledFallback: false,
      },
      { fetchCatalog: fetchBoth },
    )
    expect(disabledImport).toMatchObject({ updated: 1 })
    expect(await catalog.getEligibleModel('custom/new:free')).toBeNull()

    const reenableDoc = JSON.stringify({
      ...updateDoc,
      models: [
        scoredExisting,
        { ...newModel, displayName: 'New Route Final', enabled: true },
      ],
    })
    const reenabledImport = await transferCore.applyModelImportCore(
      {
        request,
        content: reenableDoc,
        mode: 'add_and_update',
        allowDisabledFallback: false,
      },
      { fetchCatalog: fetchBoth },
    )
    expect(reenabledImport).toMatchObject({ updated: 1 })
    expect(await catalog.getEligibleModel('custom/new:free')).not.toBeNull()

    const fallbackContent = JSON.stringify({
      ...document,
      models: [{ ...newModel, upstreamModelId: 'custom/offline:free' }],
    })
    const fallbackApply = await transferCore.applyModelImportCore(
      {
        request,
        content: fallbackContent,
        mode: 'add_missing',
        allowDisabledFallback: true,
      },
      { fetchCatalog: fetchOnlyExisting },
    )
    expect(fallbackApply).toMatchObject({ created: 1, savedDisabled: 1 })
    expect(
      (await catalog.getPublicCatalog(undefined, true)).find(
        (entry) => entry.id === 'custom/offline:free',
      ),
    ).toMatchObject({
      status: 'inactive',
      disabledReason: 'Tidak tersedia di katalog 9Router tujuan.',
    })
    expect(await catalog.getEligibleModel('custom/offline:free')).toBeNull()

    const duplicate = JSON.stringify({
      ...document,
      models: [newModel, newModel],
    })
    const duplicatePreview = await transferCore.previewModelImportCore(
      { request, content: duplicate },
      { fetchCatalog: fetchBoth },
    )
    expect(duplicatePreview.counts).toMatchObject({
      total: 2,
      create: 0,
      conflict: 2,
      invalid: 0,
    })
    expect(duplicatePreview.records).toHaveLength(0)
    expect(duplicatePreview.conflicts).toEqual([
      {
        upstreamModelId: 'custom/new:free',
        indices: [1, 2],
        message: 'ID model duplikat dalam dokumen impor.',
      },
    ])
    await expect(
      transferCore.applyModelImportCore(
        {
          request,
          content: duplicate,
          mode: 'add_missing',
          allowDisabledFallback: false,
        },
        { fetchCatalog: fetchBoth },
      ),
    ).rejects.toMatchObject({ code: 'ERR-MODEL-IMPORT-DUPLICATE' })

    const invalidContent = JSON.stringify({
      ...document,
      models: [
        newModel,
        {
          ...newModel,
          upstreamModelId: 'bad route',
          displayName: 'Invalid Row',
        },
      ],
    })
    const invalidPreview = await transferCore.previewModelImportCore(
      { request, content: invalidContent },
      { fetchCatalog: fetchBoth },
    )
    expect(invalidPreview.counts).toMatchObject({
      total: 2,
      update: 1,
      invalid: 1,
      conflict: 0,
    })
    expect(
      invalidPreview.records.map((record) => record.upstreamModelId),
    ).toEqual(['custom/new:free'])
    expect(invalidPreview.invalidRecords).toEqual([
      expect.objectContaining({
        index: 2,
        upstreamModelId: 'bad route',
      }),
    ])
    await expect(
      transferCore.applyModelImportCore(
        {
          request,
          content: invalidContent,
          mode: 'add_missing',
          allowDisabledFallback: false,
        },
        { fetchCatalog: fetchBoth },
      ),
    ).rejects.toMatchObject({ code: 'ERR-MODEL-IMPORT-SCHEMA' })
  })
})
