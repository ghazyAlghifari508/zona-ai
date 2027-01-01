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
  usageRecords,
  users,
} from '../../src/lib/db/schema'
import type { DesignCanvasDocument } from '../../src/lib/design/contracts'
import { resetRateLimitForTest } from '../../src/lib/security/rate-limit'
import { migrateIsolatedSchema } from './isolated-schema'

const { rootUrl, schemaName, objectStore, mockStreamOutputs } = vi.hoisted(
  () => {
    const rootUrl = process.env.DATABASE_URL ?? ''
    const schemaName = 'zona_design_clarify_retry_test'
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
        capture?: (opts: Record<string, unknown>) => void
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

vi.mock('../../src/lib/auth/session', () => ({
  getAuthSession: vi.fn(async (req: Request) => {
    const testUser = req.headers.get('x-test-user') ?? OWNER_ID
    return {
      user: {
        id: testUser,
        email: `${testUser}@example.com`,
        banned: false,
      },
    }
  }),
}))

vi.mock('../../src/server/core/inference-model', () => ({
  resolveInferenceModel: vi.fn(async (input: { modelId: string }) => ({
    modelId: input.modelId,
    routerModelId: `router/${input.modelId}`,
    cost: 5,
    creditTier: 'balanced',
  })),
  requireVisionCapable: vi.fn(async () => {}),
}))

vi.mock('ai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('ai')>()
  return {
    ...actual,
    streamText: vi.fn((opts: Record<string, unknown>) => {
      const next = mockStreamOutputs.shift() ?? { chunks: [] }
      next.capture?.(opts)
      const abortSignal = opts.abortSignal as AbortSignal | undefined
      const textStream = new ReadableStream<string>({
        start(controller) {
          if (next.abortError) {
            const err = new Error('Aborted')
            err.name = 'AbortError'
            controller.error(err)
            return
          }
          for (const chunk of next.chunks) {
            if (abortSignal?.aborted) break
            controller.enqueue(chunk)
          }
          controller.close()
        },
      })
      return {
        textStream,
        finishReason: Promise.resolve(next.finishReason ?? 'stop'),
        usage: Promise.resolve({
          inputTokens: 40,
          outputTokens: 60,
          totalTokens: 100,
        }),
      }
    }),
  }
})

import { finalizeArtifactVersion } from '../../src/server/core/artifact-finalization'
import { generateArtifactsCore } from '../../src/server/core/artifact-generation'
import { retryArtifactGenerationCore } from '../../src/server/core/artifacts'
import { readArtifactVersionContentCore } from '../../src/server/core/artifact-workspace'
import { getMessagesCore } from '../../src/server/core/messages'

const OWNER_ID = 'design-clarify-owner'
const OTHER_ID = 'design-clarify-other'

const BASE_DOC: DesignCanvasDocument = {
  schemaVersion: 1,
  kind: 'design-canvas',
  title: 'Coffee House',
  platform: 'mobile',
  frames: ['home', 'menu', 'checkout'].map((id, index) => ({
    id,
    name: id[0].toUpperCase() + id.slice(1),
    width: 390,
    height: 844,
    html: `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><title>${id}</title><style>body{background:#faf6f0}</style></head><body><h1>${id}</h1></body></html>`,
    position: { x: index * 502, y: 0 },
    device: 'mobile',
  })),
}

async function readEvents(response: Response): Promise<ArtifactStreamEvent[]> {
  const events: ArtifactStreamEvent[] = []
  const errors: Error[] = []
  const parser = createArtifactSseParser({
    onEvent: (event) => events.push(event),
    onError: (err) => errors.push(err),
  })
  parser.push(await response.text())
  parser.flush()
  expect(errors).toEqual([])
  return events
}

async function seedDesignBase() {
  const [conv] = await db
    .insert(conversations)
    .values({ userId: OWNER_ID, title: 'Design Clarify', mode: 'normal' })
    .returning()
  const [msg] = await db
    .insert(messages)
    .values({ conversationId: conv.id, role: 'assistant', content: '' })
    .returning()
  const genId = crypto.randomUUID()
  await db.insert(generationRuns).values({
    id: genId,
    messageId: msg.id,
    conversationId: conv.id,
    modelId: 'cx/gpt-6-luna',
    routerModelId: 'router/cx/gpt-6-luna',
    skillId: 'design-canvas',
    status: 'streaming',
    startedAt: new Date(),
  })
  const descriptor = await finalizeArtifactVersion({
    finalizationMode: 'create',
    userId: OWNER_ID,
    conversationId: conv.id,
    messageId: msg.id,
    generationId: genId,
    kind: 'design-canvas',
    title: BASE_DOC.title,
    modelId: 'cx/gpt-6-luna',
    routerModelId: 'router/cx/gpt-6-luna',
    fileName: 'coffee-house.design.json',
    mimeType: DESIGN_CANVAS_MIME_TYPE,
    designMeta: {
      frameCount: 3,
      platform: 'mobile',
      frameIds: ['home', 'menu', 'checkout'],
    },
    bytes: Buffer.from(JSON.stringify(BASE_DOC), 'utf8'),
    summary: 'Initial 3 frames',
    usage: null,
    timing: { latencyMs: 100, timeToFirstTokenMs: 20 },
  })
  return { convId: conv.id, descriptor }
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
  resetRateLimitForTest()
  await db.delete(conversations)
  await db.delete(users)
  await db.insert(users).values([
    { id: OWNER_ID, email: `${OWNER_ID}@example.com`, name: 'Owner', credits: 100 },
    { id: OTHER_ID, email: `${OTHER_ID}@example.com`, name: 'Other', credits: 100 },
  ])
})

describe.sequential('design clarification and scoped retry', () => {
  it('asks a model-backed clarification on ambiguous scope without mutating version, then applies follow-up revision to explicit target', async () => {
    const { convId, descriptor } = await seedDesignBase()
    let capturedSystem = ''
    mockStreamOutputs.push({
      capture: (opts) => {
        capturedSystem = String(opts.system ?? '')
      },
      chunks: [
        'Halaman mana yang ingin Anda ubah background-nya menjadi hitam: Home, Menu, Checkout, atau semuanya?',
      ],
    })

    const clarifyRes = await generateArtifactsCore({
      data: {
        conversationId: convId,
        modelId: 'cx/gpt-6-luna',
        content: 'Ubah warna background menjadi hitam',
        operation: {
          type: 'revise',
          targets: [
            {
              artifactId: descriptor.artifactId,
              versionId: descriptor.versionId,
              mode: 'revise',
            },
          ],
          context: [],
        },
      },
      request: new Request('http://localhost/'),
    })

    expect(clarifyRes.headers.get('X-Clarification')).toBe('1')
    const clarifyEvents = await readEvents(clarifyRes)
    expect(clarifyEvents.some((e) => e.type === 'artifact-created')).toBe(false)
    expect(clarifyEvents.at(-1)).toMatchObject({
      type: 'artifact-done',
      status: 'completed',
      clarification: true,
    })
    expect(capturedSystem).toContain('Home')
    expect(capturedSystem).toContain('Menu')
    expect(capturedSystem).toContain('Checkout')

    const [afterClarify] = await db
      .select()
      .from(artifacts)
      .where(eq(artifacts.id, descriptor.artifactId))
    expect(afterClarify.currentVersionId).toBe(descriptor.versionId)

    const versionsAfterClarify = await db
      .select()
      .from(artifactVersions)
      .where(eq(artifactVersions.artifactId, descriptor.artifactId))
    expect(versionsAfterClarify).toHaveLength(1)

    const hydrated = await getMessagesCore({
      data: { conversationId: convId },
      request: new Request('http://localhost/'),
    })
    const clarifyMsg = hydrated.at(-1)
    expect(clarifyMsg?.content).toContain('Home, Menu, Checkout')
    expect(clarifyMsg?.generationRuns[0]?.skillId).toBe('none')
    expect(clarifyMsg?.generationRuns[0]?.artifact).toBeUndefined()

    const [afterClarifyUser] = await db
      .select({ credits: users.credits })
      .from(users)
      .where(eq(users.id, OWNER_ID))
    expect(afterClarifyUser.credits).toBe(95)

    const usageAfterClarify = await db
      .select()
      .from(usageRecords)
      .where(eq(usageRecords.userId, OWNER_ID))
    expect(usageAfterClarify).toHaveLength(1)

    const updatedMenuHtml = BASE_DOC.frames[1].html.replace(
      'background:#faf6f0',
      'background:#111111',
    )
    let followUpMessages: unknown[] = []
    mockStreamOutputs.push({
      capture: (opts) => {
        followUpMessages = (opts.messages as unknown[]) ?? []
      },
      chunks: [
        '<<<ZONALLM_ASSISTANT_TEXT>>>\nBackground halaman Menu telah diubah menjadi hitam.\n<<<ZONALLM_ARTIFACT>>>\n',
        JSON.stringify({
          replace: [{ frameId: 'menu', html: updatedMenuHtml }],
          add: [],
          delete: [],
        }),
        '\n<<<ZONALLM_END_ARTIFACT>>>',
      ],
    })

    const followUpRes = await generateArtifactsCore({
      data: {
        conversationId: convId,
        modelId: 'cx/gpt-6-luna',
        content: 'Halaman Menu saja',
        operation: {
          type: 'revise',
          targets: [
            {
              artifactId: descriptor.artifactId,
              versionId: descriptor.versionId,
              mode: 'revise',
            },
          ],
          context: [],
        },
      },
      request: new Request('http://localhost/'),
    })

    expect(followUpRes.headers.get('X-Clarification')).toBeNull()
    const followUpEvents = await readEvents(followUpRes)
    expect(followUpEvents.at(-1)).toMatchObject({
      type: 'artifact-done',
      status: 'completed',
    })
    const created = followUpEvents.find((e) => e.type === 'artifact-created')
    expect(created?.type).toBe('artifact-created')
    expect(JSON.stringify(followUpMessages)).toContain('Home, Menu, Checkout')

    if (created?.type === 'artifact-created') {
      const { bytes } = await readArtifactVersionContentCore({
        userId: OWNER_ID,
        artifactId: descriptor.artifactId,
        versionId: created.versionId,
      })
      const nextDoc = JSON.parse(new TextDecoder().decode(bytes)) as DesignCanvasDocument
      expect(nextDoc.frames[0]).toEqual(BASE_DOC.frames[0])
      expect(nextDoc.frames[2]).toEqual(BASE_DOC.frames[2])
      expect(nextDoc.frames[1].html).toContain('#111111')
    }
  })

  it('clarifies negated and mixed structural intent without creating versions, and refunds on failure', async () => {
    const { convId, descriptor } = await seedDesignBase()

    mockStreamOutputs.push({
      chunks: ['Apakah Anda ingin mengubah halaman Menu atau menghapusnya?'],
    })
    const negatedRes = await generateArtifactsCore({
      data: {
        conversationId: convId,
        modelId: 'cx/gpt-6-luna',
        content: 'Jangan hapus halaman Menu, ubah background saja',
        operation: {
          type: 'revise',
          targets: [
            {
              artifactId: descriptor.artifactId,
              versionId: descriptor.versionId,
              mode: 'revise',
            },
          ],
          context: [],
        },
      },
      request: new Request('http://localhost/'),
    })
    expect(negatedRes.headers.get('X-Clarification')).toBe('1')
    expect((await readEvents(negatedRes)).at(-1)).toMatchObject({
      status: 'completed',
      clarification: true,
    })

    mockStreamOutputs.push({
      chunks: ['Apakah ingin menambah halaman Profile dulu atau menghapus Menu?'],
    })
    const mixedRes = await generateArtifactsCore({
      data: {
        conversationId: convId,
        modelId: 'cx/gpt-6-luna',
        content: 'Tambahkan halaman Profile dan hapus halaman Menu',
        operation: {
          type: 'revise',
          targets: [
            {
              artifactId: descriptor.artifactId,
              versionId: descriptor.versionId,
              mode: 'revise',
            },
          ],
          context: [],
        },
      },
      request: new Request('http://localhost/'),
    })
    expect(mixedRes.headers.get('X-Clarification')).toBe('1')
    expect((await readEvents(mixedRes)).at(-1)).toMatchObject({
      status: 'completed',
      clarification: true,
    })

    // Failed/empty clarification refunds once
    mockStreamOutputs.push({ chunks: [] })
    const failedClarify = await generateArtifactsCore({
      data: {
        conversationId: convId,
        modelId: 'cx/gpt-6-luna',
        content: 'Ubah warna',
        operation: {
          type: 'revise',
          targets: [
            {
              artifactId: descriptor.artifactId,
              versionId: descriptor.versionId,
              mode: 'revise',
            },
          ],
          context: [],
        },
      },
      request: new Request('http://localhost/'),
    })
    expect((await readEvents(failedClarify)).at(-1)).toMatchObject({
      status: 'failed',
      clarification: true,
    })
    const [account] = await db
      .select({ credits: users.credits })
      .from(users)
      .where(eq(users.id, OWNER_ID))
    // 100 - 5 (negated) - 5 (mixed) - 5 (failed) + 5 (refund) = 90
    expect(account.credits).toBe(90)

    // Invalid ID, unauthorized user, and stale version fail closed
    await expect(
      generateArtifactsCore({
        data: {
          conversationId: convId,
          modelId: 'cx/gpt-6-luna',
          content: 'Ubah background',
          operation: {
            type: 'revise',
            targets: [
              {
                artifactId: descriptor.artifactId,
                versionId: descriptor.versionId,
                mode: 'revise',
                frameId: 'missing',
              },
            ],
            context: [],
          },
        },
        request: new Request('http://localhost/'),
      }),
    ).rejects.toMatchObject({ status: 400 })

    await expect(
      generateArtifactsCore({
        data: {
          conversationId: convId,
          modelId: 'cx/gpt-6-luna',
          content: 'Ubah background Menu',
          operation: {
            type: 'revise',
            targets: [
              {
                artifactId: descriptor.artifactId,
                versionId: descriptor.versionId,
                mode: 'revise',
              },
            ],
            context: [],
          },
        },
        request: new Request('http://localhost/', {
          headers: { 'x-test-user': OTHER_ID },
        }),
      }),
    ).rejects.toMatchObject({ status: 403 })
  })

  it('retries failed scoped design revision with authoritative designFrameIds and rejects stale base', async () => {
    const { convId, descriptor } = await seedDesignBase()

    // Seed a failed revision attempt on frameId='menu'
    const [reqMsg] = await db
      .insert(messages)
      .values({
        conversationId: convId,
        role: 'user',
        content: 'Ubah background halaman ini menjadi biru gelap',
      })
      .returning()
    const [failedAssistant] = await db
      .insert(messages)
      .values({ conversationId: convId, role: 'assistant', content: '' })
      .returning()
    const failedGenId = crypto.randomUUID()
    await db.insert(generationRuns).values({
      id: failedGenId,
      messageId: failedAssistant.id,
      requestMessageId: reqMsg.id,
      conversationId: convId,
      modelId: 'cx/gpt-6-luna',
      routerModelId: 'router/cx/gpt-6-luna',
      skillId: 'design-canvas',
      status: 'failed',
      sourceArtifactId: descriptor.artifactId,
      sourceVersionId: descriptor.versionId,
      designFrameId: 'menu',
      error: { message: 'Stream interrupted', code: 'ERR-016' },
      startedAt: new Date(),
      completedAt: new Date(),
    })

    const updatedMenuHtml = BASE_DOC.frames[1].html.replace(
      'background:#faf6f0',
      'background:#0f172a',
    )
    mockStreamOutputs.push({
      chunks: [
        '<<<ZONALLM_ASSISTANT_TEXT>>>\nHalaman Menu telah diperbarui menjadi biru gelap.\n<<<ZONALLM_ARTIFACT>>>\n',
        JSON.stringify({
          replace: [{ frameId: 'menu', html: updatedMenuHtml }],
          add: [],
          delete: [],
        }),
        '\n<<<ZONALLM_END_ARTIFACT>>>',
      ],
    })

    const retryRes = await retryArtifactGenerationCore({
      generationId: failedGenId,
      request: new Request('http://localhost/'),
    })
    const events = await readEvents(retryRes)
    const statusEvents = events.filter((e) => e.type === 'artifact-status')
    expect(statusEvents.length).toBeGreaterThan(0)
    for (const evt of statusEvents) {
      expect(evt.sourceArtifactId).toBe(descriptor.artifactId)
      expect(evt.sourceVersionId).toBe(descriptor.versionId)
      expect(evt.designFrameIds).toEqual(['menu'])
    }
    expect(events.at(-1)).toMatchObject({
      type: 'artifact-done',
      status: 'completed',
      sourceArtifactId: descriptor.artifactId,
      sourceVersionId: descriptor.versionId,
      designFrameIds: ['menu'],
    })

    const created = events.find((e) => e.type === 'artifact-created')
    expect(created?.type).toBe('artifact-created')
    if (created?.type === 'artifact-created') {
      const { bytes } = await readArtifactVersionContentCore({
        userId: OWNER_ID,
        artifactId: descriptor.artifactId,
        versionId: created.versionId,
      })
      const nextDoc = JSON.parse(new TextDecoder().decode(bytes)) as DesignCanvasDocument
      expect(nextDoc.frames[0]).toEqual(BASE_DOC.frames[0])
      expect(nextDoc.frames[2]).toEqual(BASE_DOC.frames[2])
      expect(nextDoc.frames[1].html).toContain('#0f172a')
    }

    const [account] = await db
      .select({ credits: users.credits })
      .from(users)
      .where(eq(users.id, OWNER_ID))
    expect(account.credits).toBe(95)

    // Seed another failed run referencing the now-stale version v1
    const staleFailedId = crypto.randomUUID()
    await db.insert(generationRuns).values({
      id: staleFailedId,
      messageId: failedAssistant.id,
      requestMessageId: reqMsg.id,
      conversationId: convId,
      modelId: 'cx/gpt-6-luna',
      routerModelId: 'router/cx/gpt-6-luna',
      skillId: 'design-canvas',
      status: 'failed',
      sourceArtifactId: descriptor.artifactId,
      sourceVersionId: descriptor.versionId,
      designFrameId: 'menu',
      startedAt: new Date(),
      completedAt: new Date(),
    })

    await expect(
      retryArtifactGenerationCore({
        generationId: staleFailedId,
        request: new Request('http://localhost/'),
      }),
    ).rejects.toMatchObject({ status: 409 })

    const txs = await db
      .select()
      .from(creditTransactions)
      .where(eq(creditTransactions.userId, OWNER_ID))
    expect(txs).toHaveLength(1)
  })
})
