/**
 * @vitest-environment node
 */

import { eq } from 'drizzle-orm'
import postgres from 'postgres'
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import {
  type ArtifactStreamEvent,
  createArtifactSseParser,
} from '../../src/lib/ai/artifact-stream'
import { DESIGN_CANVAS_MIME_TYPE } from '../../src/lib/artifacts/contracts'
import { db } from '../../src/lib/db'
import {
  artifacts,
  artifactVersions,
  conversations,
  creditTransactions,
  generationRuns,
  messages,
  users,
} from '../../src/lib/db/schema'
import {
  DESIGN_BLOCK_CLOSE,
  DESIGN_BLOCK_OPEN,
  DESIGN_FRAME_CLOSE,
} from '../../src/lib/design/protocol'
import { migrateIsolatedSchema } from './isolated-schema'

const { rootUrl, schemaName, objectStore, mockStreamOutputs } = vi.hoisted(
  () => {
    const rootUrl = process.env.DATABASE_URL ?? ''
    const schemaName = 'zona_design_gen_test'
    const scoped = new URL(rootUrl)
    scoped.searchParams.set('options', `-csearch_path=${schemaName},public`)
    process.env.DATABASE_URL = scoped.toString()
    return {
      rootUrl,
      schemaName,
      objectStore: new Map<string, { body: Buffer; contentType: string }>(),
      mockStreamOutputs: [] as Array<{
        chunks: string[]
        finishReason?: string
        abortError?: boolean
      }>,
    }
  },
)

vi.mock('../../src/lib/r2/client', () => ({
  putObject: vi.fn(
    async (input: { key: string; body: Uint8Array; contentType: string }) => {
      objectStore.set(input.key, {
        body: Buffer.from(input.body),
        contentType: input.contentType,
      })
    },
  ),
  getObject: vi.fn(async (locator: { key: string }) => {
    const stored = objectStore.get(locator.key)
    if (!stored) throw new Error(`Missing object: ${locator.key}`)
    return { body: stored.body, contentType: stored.contentType }
  }),
  deleteObject: vi.fn(async (locator: { key: string }) => {
    objectStore.delete(locator.key)
  }),
}))

vi.mock('ai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('ai')>()
  return {
    ...actual,
    streamText: vi.fn((opts: { abortSignal?: AbortSignal }) => {
      const next = mockStreamOutputs.shift() ?? { chunks: [] }
      const textStream = new ReadableStream<string>({
        start(controller) {
          if (next.abortError) {
            const err = new Error('Aborted')
            err.name = 'AbortError'
            controller.error(err)
            return
          }
          for (const chunk of next.chunks) {
            if (opts.abortSignal?.aborted) break
            controller.enqueue(chunk)
          }
          controller.close()
        },
      })
      return {
        textStream,
        finishReason: Promise.resolve(next.finishReason ?? 'stop'),
        usage: Promise.resolve({
          inputTokens: 120,
          outputTokens: 340,
          totalTokens: 460,
        }),
      }
    }),
  }
})

import { parseDesignCanvasPayload } from '../../src/lib/design/protocol'
import { createDesignRevisionProfile } from '../../src/lib/design/revision-profile.server'
import { finalizeArtifactVersion } from '../../src/server/core/artifact-finalization'
import { executeArtifactGeneration } from '../../src/server/core/artifact-generation'
import { designCanvasProfile } from '../../src/server/core/artifact-profiles'
import { readArtifactVersionContentCore } from '../../src/server/core/artifact-workspace'

const USER_ID = 'design-gen-user'

const VALID_DESIGN_PAYLOAD = [
  DESIGN_BLOCK_OPEN,
  JSON.stringify({
    title: 'Coffee House App',
    platform: 'mobile',
    concept: 'Warm cream canvas with roasted espresso typography',
  }),
  '<<<ZONALLM_FRAME id="home" name="Home" width="390" height="844">>>',
  '<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><title>Home</title><style>body{background:#faf6f0;color:#2b1d14;font-family:system-ui,sans-serif}</style></head><body><h1>Coffee House</h1><p>Pesan kopi pilihanmu.</p></body></html>',
  DESIGN_FRAME_CLOSE,
  '<<<ZONALLM_FRAME id="menu" name="Menu" width="390" height="844">>>',
  '<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><title>Menu</title><style>body{background:#faf6f0;color:#2b1d14;font-family:system-ui,sans-serif}</style></head><body><h1>Menu Kopi</h1><p>Espresso, Latte, Pour Over.</p></body></html>',
  DESIGN_FRAME_CLOSE,
  DESIGN_BLOCK_CLOSE,
].join('\n')

const UNSAFE_DESIGN_PAYLOAD = [
  DESIGN_BLOCK_OPEN,
  JSON.stringify({ title: 'Unsafe App', platform: 'mobile' }),
  '<<<ZONALLM_FRAME id="home" name="Home" width="390" height="844">>>',
  '<!DOCTYPE html><html><head><title>Bad</title></head><body><script>alert(1)</script><h1>Bad</h1></body></html>',
  DESIGN_FRAME_CLOSE,
  DESIGN_BLOCK_CLOSE,
].join('\n')

async function readEvents(response: Response): Promise<ArtifactStreamEvent[]> {
  const events: ArtifactStreamEvent[] = []
  const errors: Error[] = []
  const parser = createArtifactSseParser({
    onEvent: (event) => events.push(event),
    onError: (err) => errors.push(err),
  })
  const text = await response.text()
  parser.push(text)
  parser.flush()
  expect(errors).toEqual([])
  return events
}

async function seedPendingRun(cost = 5) {
  const [conv] = await db
    .insert(conversations)
    .values({ userId: USER_ID, title: 'Design Gen', mode: 'normal' })
    .returning()
  const [assistantMsg] = await db
    .insert(messages)
    .values({ conversationId: conv.id, role: 'assistant', content: '' })
    .returning()
  const genId = crypto.randomUUID()
  await db.insert(generationRuns).values({
    id: genId,
    messageId: assistantMsg.id,
    conversationId: conv.id,
    modelId: 'model-a',
    routerModelId: 'router/model-a',
    skillId: 'design-canvas',
    status: 'streaming',
    startedAt: new Date(),
  })
  await db
    .update(users)
    .set({ credits: 100 - cost })
    .where(eq(users.id, USER_ID))
  await db.insert(creditTransactions).values({
    userId: USER_ID,
    generationRunId: genId,
    amount: -cost,
    type: 'deduction',
    modelId: 'model-a',
    balanceAfter: 100 - cost,
    description: 'reserve',
  })
  return { convId: conv.id, assistantMsgId: assistantMsg.id, genId }
}

async function withRootClient(run: (client: postgres.Sql) => Promise<void>) {
  const client = postgres(rootUrl, { max: 1 })
  try {
    await run(client)
  } finally {
    await client.end()
  }
}

beforeAll(async () => {
  await withRootClient(async (client) => {
    await client.unsafe(`DROP SCHEMA IF EXISTS ${schemaName} CASCADE`)
    await client.unsafe(`CREATE SCHEMA ${schemaName}`)
    await client.unsafe(`SET search_path TO ${schemaName}, public`)
    await migrateIsolatedSchema(client, schemaName)
  })
}, 60_000)

afterAll(async () => {
  await withRootClient(async (client) => {
    await client.unsafe(`DROP SCHEMA IF EXISTS ${schemaName} CASCADE`)
  })
})

beforeEach(async () => {
  objectStore.clear()
  mockStreamOutputs.length = 0
  await db.delete(conversations)
  await db.delete(users)
  await db.insert(users).values({
    id: USER_ID,
    email: `${USER_ID}@example.com`,
    name: 'Design Gen User',
    credits: 100,
  })
})

describe.sequential('design canvas generation pipeline', () => {
  it('streams natural assistant text, frame status, validates, persists artifact with designMeta, and settles completed', async () => {
    const { convId, assistantMsgId, genId } = await seedPendingRun(5)
    mockStreamOutputs.push({
      chunks: [
        '<<<ZONALLM_ASSISTANT_TEXT>>>\nSaya merancang dua layar mobile dengan warna cream hangat.\n<<<ZONALLM_ARTIFACT>>>\n',
        `${VALID_DESIGN_PAYLOAD}\n<<<ZONALLM_END_ARTIFACT>>>`,
      ],
    })

    const res = await executeArtifactGeneration({
      profile: designCanvasProfile,
      operation: 'create',
      userId: USER_ID,
      convId,
      assistantMsgId,
      genId,
      modelId: 'model-a',
      routerModelId: 'router/model-a',
      cost: 5,
      userContent: 'Buat desain mobile coffee shop Home dan Menu.',
      aiMessages: [
        {
          role: 'user',
          content: 'Buat desain mobile coffee shop Home dan Menu.',
        },
      ],
      systemPrompt: designCanvasProfile.buildSystemPrompt({
        userContent: 'Buat desain mobile coffee shop Home dan Menu.',
        ragSuffix: '',
      }),
      startTime: Date.now(),
    })

    const events = await readEvents(res)
    expect(
      events.some(
        (e) =>
          e.type === 'artifact-status' &&
          e.phase === 'generating' &&
          e.section === 'Menu',
      ),
    ).toBe(true)
    const created = events.find((e) => e.type === 'artifact-created')
    expect(created).toBeTruthy()
    if (created?.type === 'artifact-created') {
      expect(created.kind).toBe('design-canvas')
      expect(created.artifact.mimeType).toBe(DESIGN_CANVAS_MIME_TYPE)
      expect(created.designMeta).toEqual({
        frameCount: 2,
        platform: 'mobile',
        frameIds: ['home', 'menu'],
      })
    }
    expect(events.at(-1)).toMatchObject({
      type: 'artifact-done',
      status: 'completed',
    })

    const persistedArtifacts = await db
      .select()
      .from(artifacts)
      .where(eq(artifacts.conversationId, convId))
    expect(persistedArtifacts).toHaveLength(1)
    expect(persistedArtifacts[0].kind).toBe('design-canvas')

    const persistedVersions = await db
      .select()
      .from(artifactVersions)
      .where(eq(artifactVersions.artifactId, persistedArtifacts[0].id))
    expect(persistedVersions).toHaveLength(1)
    expect(persistedVersions[0].designMeta?.frameCount).toBe(2)

    const [user] = await db.select().from(users).where(eq(users.id, USER_ID))
    expect(user.credits).toBe(95)
  })

  it('runs a single bounded correction pass when initial HTML fails security validation', async () => {
    const { convId, assistantMsgId, genId } = await seedPendingRun(5)
    mockStreamOutputs.push(
      {
        chunks: [
          `<<<ZONALLM_ASSISTANT_TEXT>>>\nMencoba merancang aplikasi.\n<<<ZONALLM_ARTIFACT>>>\n${UNSAFE_DESIGN_PAYLOAD}\n<<<ZONALLM_END_ARTIFACT>>>`,
        ],
      },
      { chunks: [VALID_DESIGN_PAYLOAD] },
    )

    const res = await executeArtifactGeneration({
      profile: designCanvasProfile,
      operation: 'create',
      userId: USER_ID,
      convId,
      assistantMsgId,
      genId,
      modelId: 'model-a',
      routerModelId: 'router/model-a',
      cost: 5,
      userContent: 'Buat desain mobile coffee shop.',
      aiMessages: [
        { role: 'user', content: 'Buat desain mobile coffee shop.' },
      ],
      systemPrompt: 'sys',
      startTime: Date.now(),
    })

    const events = await readEvents(res)
    expect(
      events.some(
        (e) =>
          e.type === 'artifact-status' && e.section === 'format correction',
      ),
    ).toBe(true)
    expect(events.at(-1)).toMatchObject({
      type: 'artifact-done',
      status: 'completed',
    })
  })

  it('rejects persistent unsafe HTML, creates no artifact, and refunds credits once', async () => {
    const { convId, assistantMsgId, genId } = await seedPendingRun(5)
    mockStreamOutputs.push(
      {
        chunks: [
          `<<<ZONALLM_ASSISTANT_TEXT>>>\nMencoba merancang.\n<<<ZONALLM_ARTIFACT>>>\n${UNSAFE_DESIGN_PAYLOAD}\n<<<ZONALLM_END_ARTIFACT>>>`,
        ],
      },
      { chunks: [UNSAFE_DESIGN_PAYLOAD] },
    )

    const res = await executeArtifactGeneration({
      profile: designCanvasProfile,
      operation: 'create',
      userId: USER_ID,
      convId,
      assistantMsgId,
      genId,
      modelId: 'model-a',
      routerModelId: 'router/model-a',
      cost: 5,
      userContent: 'Buat desain mobile.',
      aiMessages: [{ role: 'user', content: 'Buat desain mobile.' }],
      systemPrompt: 'sys',
      startTime: Date.now(),
    })

    const events = await readEvents(res)
    expect(events.some((e) => e.type === 'artifact-created')).toBe(false)
    expect(events.some((e) => e.type === 'artifact-error')).toBe(true)
    expect(events.at(-1)).toMatchObject({
      type: 'artifact-done',
      status: 'failed',
    })

    const rows = await db
      .select()
      .from(artifacts)
      .where(eq(artifacts.conversationId, convId))
    expect(rows).toHaveLength(0)

    const [user] = await db.select().from(users).where(eq(users.id, USER_ID))
    expect(user.credits).toBe(100)
  })

  it('rejects out-of-scope AI revision after one correction and keeps the persisted base with exactly one refund', async () => {
    const { convId, assistantMsgId, genId } = await seedPendingRun(5)
    const parsed = parseDesignCanvasPayload(VALID_DESIGN_PAYLOAD)
    if (!parsed.ok) throw new Error('Invalid deterministic design fixture')
    const document = JSON.stringify(parsed.document)
    const initial = await finalizeArtifactVersion({
      finalizationMode: 'create',
      userId: USER_ID,
      conversationId: convId,
      messageId: assistantMsgId,
      generationId: genId,
      kind: 'design-canvas',
      title: parsed.document.title,
      modelId: 'model-a',
      routerModelId: 'router/model-a',
      fileName: 'coffee.design.json',
      mimeType: DESIGN_CANVAS_MIME_TYPE,
      bytes: Buffer.from(document),
      summary: 'Fixture design',
      usage: null,
      timing: { latencyMs: 10, timeToFirstTokenMs: 1 },
    })
    const [message] = await db
      .insert(messages)
      .values({ conversationId: convId, role: 'assistant', content: '' })
      .returning()
    const revisionId = crypto.randomUUID()
    await db
      .insert(generationRuns)
      .values({
        id: revisionId,
        messageId: message.id,
        conversationId: convId,
        modelId: 'model-a',
        routerModelId: 'router/model-a',
        skillId: 'design-canvas',
        status: 'streaming',
        sourceArtifactId: initial.artifactId,
        sourceVersionId: initial.versionId,
        designFrameId: 'menu',
      })
    await db.update(users).set({ credits: 90 }).where(eq(users.id, USER_ID))
    await db
      .insert(creditTransactions)
      .values({
        userId: USER_ID,
        generationRunId: revisionId,
        amount: -5,
        type: 'deduction',
        modelId: 'model-a',
        balanceAfter: 90,
        description: 'reserve revision',
      })
    const instruction = 'Change the selected frame background.'
    const profile = createDesignRevisionProfile({
      sourceMarkdown: document,
      instruction,
      frameId: 'menu',
      artifactId: initial.artifactId,
      versionId: initial.versionId,
    })
    const invalid = JSON.stringify({
      replace: [{ frameId: 'home', html: parsed.document.frames[0].html }],
      add: [],
      delete: [],
    })
    mockStreamOutputs.push(
      {
        chunks: [
          `<<<ZONALLM_ASSISTANT_TEXT>>>\nPreparing revision.\n<<<ZONALLM_ARTIFACT>>>\n${invalid}\n<<<ZONALLM_END_ARTIFACT>>>`,
        ],
      },
      { chunks: [invalid] },
    )
    const response = await executeArtifactGeneration({
      profile,
      operation: 'revise',
      userId: USER_ID,
      convId,
      assistantMsgId: message.id,
      genId: revisionId,
      modelId: 'model-a',
      routerModelId: 'router/model-a',
      cost: 5,
      userContent: instruction,
      aiMessages: [{ role: 'user', content: instruction }],
      systemPrompt: profile.buildRevisionSystemPrompt({
        instruction,
        sourceMarkdown: document,
        ragSuffix: '',
      }),
      startTime: Date.now(),
      artifactId: initial.artifactId,
      sourceArtifactId: initial.artifactId,
      sourceVersionId: initial.versionId,
      expectedCurrentVersionId: initial.versionId,
    })
    const events = await readEvents(response)
    expect(events.at(-1)).toMatchObject({
      type: 'artifact-done',
      status: 'failed',
    })
    expect(events.some((event) => event.type === 'artifact-created')).toBe(
      false,
    )
    const [artifact] = await db
      .select()
      .from(artifacts)
      .where(eq(artifacts.id, initial.artifactId))
    expect(artifact.currentVersionId).toBe(initial.versionId)
    const persisted = await readArtifactVersionContentCore({
      userId: USER_ID,
      artifactId: initial.artifactId,
      versionId: initial.versionId,
    })
    expect(new TextDecoder().decode(persisted.bytes)).toBe(document)
    const [user] = await db.select().from(users).where(eq(users.id, USER_ID))
    expect(user.credits).toBe(95)
    const transactions = await db
      .select()
      .from(creditTransactions)
      .where(eq(creditTransactions.generationRunId, revisionId))
    expect(
      transactions.filter((transaction) => transaction.type === 'refund'),
    ).toHaveLength(1)
  })

  it('refunds credits on cancellation and leaves no artifact persisted', async () => {
    const { convId, assistantMsgId, genId } = await seedPendingRun(5)
    const abortController = new AbortController()
    abortController.abort()
    mockStreamOutputs.push({ chunks: [], abortError: true })

    const res = await executeArtifactGeneration({
      signal: abortController.signal,
      profile: designCanvasProfile,
      operation: 'create',
      userId: USER_ID,
      convId,
      assistantMsgId,
      genId,
      modelId: 'model-a',
      routerModelId: 'router/model-a',
      cost: 5,
      userContent: 'Buat desain mobile.',
      aiMessages: [{ role: 'user', content: 'Buat desain mobile.' }],
      systemPrompt: 'sys',
      startTime: Date.now(),
    })

    const events = await readEvents(res)
    expect(events.at(-1)).toMatchObject({
      type: 'artifact-done',
      status: 'cancelled',
    })

    const rows = await db
      .select()
      .from(artifacts)
      .where(eq(artifacts.conversationId, convId))
    expect(rows).toHaveLength(0)

    const [user] = await db.select().from(users).where(eq(users.id, USER_ID))
    expect(user.credits).toBe(100)
  })
})
