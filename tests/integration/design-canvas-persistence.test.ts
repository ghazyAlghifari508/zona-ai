/**
 * @vitest-environment node
 */

import { eq } from 'drizzle-orm'
import postgres from 'postgres'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { DESIGN_CANVAS_MIME_TYPE } from '../../src/lib/artifacts/contracts'
import {
  buildDesignMeta,
  type DesignCanvasDocument,
} from '../../src/lib/design/contracts'
import { db } from '../../src/lib/db'
import {
  artifacts,
  artifactVersions,
  conversations,
  generationRuns,
  messages,
  users,
} from '../../src/lib/db/schema'
import { migrateIsolatedSchema } from './isolated-schema'

const { rootUrl, schemaName, objectStore } = vi.hoisted(() => {
  const rootUrl = process.env.DATABASE_URL ?? ''
  const schemaName = 'zona_design_canvas_test'
  const scoped = new URL(rootUrl)
  scoped.searchParams.set('options', `-csearch_path=${schemaName},public`)
  process.env.DATABASE_URL = scoped.toString()
  return {
    rootUrl,
    schemaName,
    objectStore: new Map<string, { body: Buffer; contentType: string }>(),
  }
})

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
    const isBanned = req.headers.get('x-test-banned') === '1'
    return {
      user: {
        id: testUser,
        email: `${testUser}@example.com`,
        banned: isBanned,
      },
    }
  }),
}))

import { getArtifactVersionRoute } from '../../src/routes/api/artifacts/$artifactId/versions/$versionId'
import { buildArtifactCatalogContext } from '../../src/server/core/artifact-catalog-context'
import { finalizeArtifactVersion } from '../../src/server/core/artifact-finalization'
import { planArtifactOperations } from '../../src/server/core/artifact-operations'
import { getOwnedArtifact, listConversationArtifactSummaries, updateOwnedDesignCanvasLayout } from '../../src/server/core/artifact-repository'
import { saveDesignSourceCore } from '../../src/server/core/design-source.server'
import { readArtifactVersionContentCore } from '../../src/server/core/artifact-workspace'
import { saveDesignCanvasLayoutCore } from '../../src/server/core/design-layout.server'
import { buildModelHistory } from '../../src/server/core/history'
import { skillSupportsCompare } from '../../src/lib/chat/skills'
import { resetRateLimitForTest } from '../../src/lib/security/rate-limit'
import { RATE_LIMIT_DESIGN_LAYOUT_PER_MINUTE } from '../../src/lib/utils/constants'

const OWNER_ID = 'design-canvas-owner'
const OTHER_ID = 'design-canvas-other'

function sampleDoc(frameCount: 1 | 2): DesignCanvasDocument {
  const frames =
    frameCount === 1
      ? [
          {
            id: 'landing',
            name: 'Landing',
            width: 1440,
            height: 900,
            html: '<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><title>Landing</title></head><body><h1>Landing Page</h1></body></html>',
            position: { x: 80, y: 80 },
            device: 'desktop' as const,
          },
        ]
      : [
          {
            id: 'home',
            name: 'Home',
            width: 390,
            height: 844,
            html: '<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><title>Home</title></head><body><h1>Home Screen</h1></body></html>',
            position: { x: 80, y: 80 },
            device: 'mobile' as const,
          },
          {
            id: 'menu',
            name: 'Menu',
            width: 390,
            height: 844,
            html: '<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><title>Menu</title></head><body><h1>Menu Screen</h1></body></html>',
            position: { x: 582, y: 80 },
            device: 'mobile' as const,
          },
        ]
  return {
    schemaVersion: 1,
    kind: 'design-canvas',
    title: frameCount === 1 ? 'Single Landing' : 'Coffee House',
    platform: frameCount === 1 ? 'desktop' : 'mobile',
    frames,
  }
}

async function withRootClient(run: (client: postgres.Sql) => Promise<void>) {
  const client = postgres(rootUrl, { max: 1 })
  try {
    await run(client)
  } finally {
    await client.end()
  }
}

async function seedDesignArtifact(frameCount: 1 | 2) {
  const doc = sampleDoc(frameCount)
  const serialized = JSON.stringify(doc)
  const [conv] = await db
    .insert(conversations)
    .values({ userId: OWNER_ID, title: doc.title, mode: 'normal' })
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
    modelId: 'model-a',
    routerModelId: 'router/model-a',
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
    title: doc.title,
    modelId: 'model-a',
    routerModelId: 'router/model-a',
    fileName: `${doc.title.toLowerCase().replace(/\s+/g, '-')}.design.json`,
    mimeType: DESIGN_CANVAS_MIME_TYPE,
    designMeta: buildDesignMeta(doc),
    bytes: Buffer.from(serialized, 'utf8'),
    summary: `Saya merancang ${doc.frames.length} layar untuk ${doc.title}.`,
    usage: null,
    timing: { latencyMs: 120, timeToFirstTokenMs: 40 },
  })
  return { convId: conv.id, genId, descriptor, doc, serialized }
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
  resetRateLimitForTest()
  await db.delete(conversations)
  await db.delete(users)
  await db.insert(users).values([
    { id: OWNER_ID, email: `${OWNER_ID}@example.com`, name: 'Owner', credits: 100 },
    { id: OTHER_ID, email: `${OTHER_ID}@example.com`, name: 'Other', credits: 100 },
  ])
})

describe.sequential('design canvas persistence, layout, security, and download', () => {
  it('persists designMeta separately, keeps generationRuns.content null, and omits raw HTML from model history', async () => {
    const { convId, genId, descriptor, doc } = await seedDesignArtifact(2)
    expect(descriptor.designMeta).toEqual({
      frameCount: 2,
      platform: 'mobile',
      frameIds: ['home', 'menu'],
    })

    const [run] = await db
      .select({ content: generationRuns.content })
      .from(generationRuns)
      .where(eq(generationRuns.id, genId))
    expect(run?.content).toBeNull()

    const summaries = await listConversationArtifactSummaries({
      userId: OWNER_ID,
      conversationId: convId,
    })
    expect(summaries).toHaveLength(1)
    expect(summaries[0].designMeta?.frameCount).toBe(2)

    const catalogText = buildArtifactCatalogContext(summaries)
    expect(catalogText).toContain('2 frame')
    expect(catalogText).toContain(doc.title)

    const history = await buildModelHistory(convId)
    expect(JSON.stringify(history)).not.toContain('<!DOCTYPE html>')
  })

  it('persists layout updates without creating versions, mutating HTML, or allowing cross-user access', async () => {
    const { descriptor, serialized } = await seedDesignArtifact(2)
    const beforeVersions = await db
      .select()
      .from(artifactVersions)
      .where(eq(artifactVersions.artifactId, descriptor.artifactId))
    expect(beforeVersions).toHaveLength(1)

    const saved = await updateOwnedDesignCanvasLayout({
      userId: OWNER_ID,
      artifactId: descriptor.artifactId,
      patch: {
        frames: {
          home: { position: { x: 240, y: 180 } },
          unknown: { position: { x: 1, y: 1 } },
        },
        viewport: { zoom: 0.72, pan: { x: 30, y: 15 } },
      },
    })
    expect(saved.frames).toEqual({
      home: { position: { x: 240, y: 180 } },
    })
    expect(saved.viewport).toEqual({ zoom: 0.72, pan: { x: 30, y: 15 } })

    const afterVersions = await db
      .select()
      .from(artifactVersions)
      .where(eq(artifactVersions.artifactId, descriptor.artifactId))
    expect(afterVersions).toHaveLength(1)

    const detail = await getOwnedArtifact({
      userId: OWNER_ID,
      artifactId: descriptor.artifactId,
    })
    expect(detail.currentVersionId).toBe(descriptor.versionId)
    expect(detail.layoutState?.frames.home.position).toEqual({ x: 240, y: 180 })
    const storedEntry = [...objectStore.values()][0]
    expect(storedEntry?.body.toString('utf8')).toBe(serialized)

    await expect(
      updateOwnedDesignCanvasLayout({
        userId: OTHER_ID,
        artifactId: descriptor.artifactId,
        patch: { viewport: { zoom: 1, pan: { x: 0, y: 0 } } },
      }),
    ).rejects.toMatchObject({ status: 404 })

    await expect(
      getOwnedArtifact({
        userId: OTHER_ID,
        artifactId: descriptor.artifactId,
      }),
    ).rejects.toMatchObject({ status: 404 })
  })

  it('serves sandboxed JSON, standalone HTML for single-frame, and ZIP for multi-frame downloads', async () => {
    const single = await seedDesignArtifact(1)
    const multi = await seedDesignArtifact(2)

    const jsonRes = await getArtifactVersionRoute({
      request: new Request('http://localhost/'),
      params: {
        artifactId: single.descriptor.artifactId,
        versionId: single.descriptor.versionId,
      },
    })
    expect(jsonRes.status).toBe(200)
    expect(jsonRes.headers.get('Content-Type')).toContain(
      DESIGN_CANVAS_MIME_TYPE,
    )
    expect(jsonRes.headers.get('Content-Disposition')).toContain('attachment;')
    expect(jsonRes.headers.get('Content-Security-Policy')).toBe('sandbox')
    expect(jsonRes.headers.get('X-Content-Type-Options')).toBe('nosniff')

    const htmlRes = await getArtifactVersionRoute({
      request: new Request('http://localhost/?download=1'),
      params: {
        artifactId: single.descriptor.artifactId,
        versionId: single.descriptor.versionId,
      },
    })
    expect(htmlRes.status).toBe(200)
    expect(htmlRes.headers.get('Content-Type')).toBe('text/html; charset=utf-8')
    expect(htmlRes.headers.get('Content-Disposition')).toContain(
      'single-landing.html',
    )
    expect(htmlRes.headers.get('Content-Security-Policy')).toBe('sandbox')
    expect(await htmlRes.text()).toContain('<h1>Landing Page</h1>')

    const zipRes = await getArtifactVersionRoute({
      request: new Request('http://localhost/?download=1'),
      params: {
        artifactId: multi.descriptor.artifactId,
        versionId: multi.descriptor.versionId,
      },
    })
    expect(zipRes.status).toBe(200)
    expect(zipRes.headers.get('Content-Type')).toBe('application/zip')
    expect(zipRes.headers.get('Content-Disposition')).toContain(
      'coffee-house.zip',
    )
    const zipBytes = new Uint8Array(await zipRes.arrayBuffer())
    expect(zipBytes[0]).toBe(0x50)
    expect(zipBytes[1]).toBe(0x4b)

    const deniedRes = await getArtifactVersionRoute({
      request: new Request('http://localhost/?download=1', {
        headers: { 'x-test-user': OTHER_ID },
      }),
      params: {
        artifactId: multi.descriptor.artifactId,
        versionId: multi.descriptor.versionId,
      },
    })
    expect(deniedRes.status).toBe(404)
  })

  it('plans create and scoped design revision while compare remains disabled', async () => {
    const planned = await planArtifactOperations({
      userId: OWNER_ID,
      operation: { type: 'create', skillId: 'design-canvas', context: [] },
    })
    expect(planned).toHaveLength(1)
    expect(planned[0].kind).toBe('design-canvas')
    expect(skillSupportsCompare('design-canvas')).toBe(false)

    const seeded = await seedDesignArtifact(1)
    const operation = { type: 'revise' as const, targets: [{artifactId: seeded.descriptor.artifactId, versionId: seeded.descriptor.versionId, mode: 'revise' as const, frameId:'landing'}], context: []}
    const revised = await planArtifactOperations({userId:OWNER_ID,operation})
    expect(revised[0]).toMatchObject({type:'revise',kind:'design-canvas',frameId:'landing'})
    await expect(planArtifactOperations({userId:OWNER_ID,operation:{...operation,targets:[{...operation.targets[0],frameId:'missing'}]}})).rejects.toMatchObject({status:400})
  })

  it('saves manual edits as immutable versions without changing credits or generation records, and restores history', async () => {
    const {descriptor, doc, genId} = await seedDesignArtifact(2)
    const request = new Request('http://localhost/', {headers:{'x-test-user':OWNER_ID}})
    const data = {artifactId:descriptor.artifactId,versionId:descriptor.versionId,expectedCurrentVersionId:descriptor.versionId,edits:[{frameId:'menu',html:doc.frames[1].html.replace('Menu Screen','New menu')}]}
    const saved = await saveDesignSourceCore({data,request})
    expect(saved.currentVersion).toBe(2)
    const actual = await readArtifactVersionContentCore({userId:OWNER_ID,artifactId:descriptor.artifactId,versionId:saved.currentVersionId})
    const updated = JSON.parse(new TextDecoder().decode(actual.bytes))
    expect(updated.frames[0]).toEqual(doc.frames[0])
    expect(updated.frames[1].html).toContain('New menu')
    const old = await readArtifactVersionContentCore({userId:OWNER_ID,artifactId:descriptor.artifactId,versionId:descriptor.versionId})
    expect(JSON.parse(new TextDecoder().decode(old.bytes))).toEqual(doc)
    await expect(saveDesignSourceCore({data,request})).rejects.toMatchObject({status:409})
    await expect(saveDesignSourceCore({data,request:new Request('http://localhost/',{headers:{'x-test-user':OTHER_ID}})})).rejects.toMatchObject({status:404})
    const restored = await saveDesignSourceCore({data:{artifactId:descriptor.artifactId,versionId:descriptor.versionId,expectedCurrentVersionId:saved.currentVersionId},request})
    expect(restored.currentVersion).toBe(3)
    const [balance] = await db.select({credits:users.credits}).from(users).where(eq(users.id,OWNER_ID))
    expect(balance.credits).toBe(100)
    const runs = await db.select().from(generationRuns).where(eq(generationRuns.id,genId))
    expect(runs[0].status).toBe('completed')
    const versions = await db.select().from(artifactVersions).where(eq(artifactVersions.artifactId,descriptor.artifactId))
    expect(versions.filter(item=>item.revisionOrigin==='manual')).toHaveLength(2)
  })

  it('enforces session ownership inside saveDesignCanvasLayoutCore', async () => {
    const seeded = await seedDesignArtifact(2)
    const saved = await saveDesignCanvasLayoutCore({
      data: {
        artifactId: seeded.descriptor.artifactId,
        patch: { frames: { home: { position: { x: 300, y: 150 } } } },
      },
      request: new Request('http://localhost/', {
        headers: { 'x-test-user': OWNER_ID },
      }),
    })
    expect(saved.frames.home.position).toEqual({ x: 300, y: 150 })

    await expect(
      saveDesignCanvasLayoutCore({
        data: {
          artifactId: seeded.descriptor.artifactId,
          patch: { frames: { home: { position: { x: 10, y: 10 } } } },
        },
        request: new Request('http://localhost/', {
          headers: { 'x-test-user': OTHER_ID },
        }),
      }),
    ).rejects.toMatchObject({ status: 404 })
  })

  it('enforces rate limiting on saveDesignCanvasLayoutCore and rejects banned users on download', async () => {
    const seeded = await seedDesignArtifact(1)
    const bannedRes = await getArtifactVersionRoute({
      request: new Request('http://localhost/?download=1', {
        headers: { 'x-test-banned': '1' },
      }),
      params: {
        artifactId: seeded.descriptor.artifactId,
        versionId: seeded.descriptor.versionId,
      },
    })
    expect(bannedRes.status).toBe(403)

    resetRateLimitForTest()
    for (let i = 0; i < RATE_LIMIT_DESIGN_LAYOUT_PER_MINUTE; i++) {
      await saveDesignCanvasLayoutCore({
        data: {
          artifactId: seeded.descriptor.artifactId,
          patch: { viewport: { zoom: 1, pan: { x: i, y: 0 } } },
        },
        request: new Request('http://localhost/', {
          headers: { 'x-test-user': OWNER_ID },
        }),
      })
    }
    await expect(
      saveDesignCanvasLayoutCore({
        data: {
          artifactId: seeded.descriptor.artifactId,
          patch: { viewport: { zoom: 1, pan: { x: 999, y: 0 } } },
        },
        request: new Request('http://localhost/', {
          headers: { 'x-test-user': OWNER_ID },
        }),
      }),
    ).rejects.toMatchObject({ status: 429, code: 'ERR-017' })
  })
})
