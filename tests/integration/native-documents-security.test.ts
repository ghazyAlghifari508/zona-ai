/**
 * @vitest-environment node
 */
import { eq, inArray } from 'drizzle-orm'
import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { PDF_MIME_TYPE } from '../../src/lib/artifacts/contracts'
import { db } from '../../src/lib/db'
import {
  attachments,
  conversations,
  generationRuns,
  messages,
  users,
} from '../../src/lib/db/schema'
import { generateDocumentBinary } from '../../src/lib/documents/generators/index'
import { parseDocumentSpec } from '../../src/lib/documents/spec'
import { getArtifactVersionPreviewRoute } from '../../src/routes/api/artifacts/$artifactId/versions/$versionId/preview'
import { getArtifactVersionRoute } from '../../src/routes/api/artifacts/$artifactId/versions/$versionId'
import { commitNativeDocumentArtifact } from '../../src/server/core/artifact-finalization'
import { getMessagesCore } from '../../src/server/core/messages'
import { migrateIsolatedSchema } from './isolated-schema'

const { rootUrl, schemaName, sessionHolder, memoryStore } = vi.hoisted(() => {
  const rootUrl = process.env.DATABASE_URL ?? ''
  const schemaName = 'zona_native_docs_sec_test'
  const scoped = new URL(rootUrl)
  scoped.searchParams.set('options', `-csearch_path=${schemaName},public`)
  process.env.DATABASE_URL = scoped.toString()
  return {
    rootUrl,
    schemaName,
    sessionHolder: { userId: 'sec-owner-a' },
    memoryStore: new Map<string, { body: Buffer; contentType: string }>(),
  }
})

vi.mock('../../src/lib/auth/session', () => ({
  getAuthSession: async () => ({
    user: { id: sessionHolder.userId, email: `${sessionHolder.userId}@example.com` },
  }),
}))

vi.mock('../../src/lib/r2/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/lib/r2/client')>()
  return {
    ...actual,
    putObject: async (input: { key: string; body: Uint8Array; contentType: string }) => {
      memoryStore.set(input.key, {
        body: Buffer.from(input.body),
        contentType: input.contentType,
      })
    },
    getObject: async (input: { key: string }) => {
      const found = memoryStore.get(input.key)
      if (!found) throw new Error('Object not found')
      return found
    },
    deleteObject: async (input: { key: string }) => {
      memoryStore.delete(input.key)
    },
  }
})

const OWNER_A = 'sec-owner-a'
const OWNER_B = 'sec-owner-b'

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
  await db.insert(users).values([
    { id: OWNER_A, email: `${OWNER_A}@example.com`, name: 'Owner A' },
    { id: OWNER_B, email: `${OWNER_B}@example.com`, name: 'Owner B' },
  ])
}, 60_000)

afterAll(async () => {
  await withRootClient(async (client) => {
    await client.unsafe(`DROP SCHEMA IF EXISTS ${schemaName} CASCADE`)
  })
})

describe.sequential('native documents authorization, download, and prose preservation', () => {
  it('enforces ownership on binary download and preview routes and preserves natural chat prose', async () => {
    sessionHolder.userId = OWNER_A
    const [conv] = await db
      .insert(conversations)
      .values({ userId: OWNER_A, title: 'Sec Thread' })
      .returning({ id: conversations.id })

    const [assistantMsg] = await db
      .insert(messages)
      .values({
        conversationId: conv.id,
        role: 'assistant',
        content: 'Saya menyusun laporan berdasarkan data penjualan kuartal ini.',
      })
      .returning({ id: messages.id })

    const [run] = await db
      .insert(generationRuns)
      .values({
        messageId: assistantMsg.id,
        conversationId: conv.id,
        modelId: 'model-a',
        routerModelId: 'router/model-a',
        skillId: 'none',
        status: 'streaming',
        content: 'Saya menyusun laporan berdasarkan data penjualan kuartal ini.',
      })
      .returning({ id: generationRuns.id })

    const pdfSpec = parseDocumentSpec({
      format: 'pdf',
      title: 'Laporan Rahasia',
      fileName: '../secret/Laporan "Q4".pdf',
      blocks: [{ type: 'paragraph', text: 'Isi laporan rahasia.' }],
    })
    if (!pdfSpec.ok) throw new Error('Invalid spec')
    const pdfBin = await generateDocumentBinary(pdfSpec.spec)

    const bytes = new Uint8Array(pdfBin.bytes.byteLength)
    bytes.set(pdfBin.bytes)
    const created = await commitNativeDocumentArtifact({
      mode: 'create',
      userId: OWNER_A,
      conversationId: conv.id,
      messageId: assistantMsg.id,
      generationId: run.id,
      kind: 'pdf',
      title: 'Laporan Rahasia',
      modelId: 'model-a',
      routerModelId: 'router/model-a',
      fileName: pdfBin.fileName,
      mimeType: PDF_MIME_TYPE,
      sourceSpec: pdfSpec.spec,
      bytes,
    })

    await db
      .update(generationRuns)
      .set({ status: 'completed', completedAt: new Date() })
      .where(eq(generationRuns.id, run.id))

    // Natural prose is preserved alongside native document descriptor
    const threadMessages = await getMessagesCore({
      data: { conversationId: conv.id },
      request: new Request('http://localhost/'),
    })
    expect(threadMessages).toHaveLength(1)
    expect(threadMessages[0].content).toBe(
      'Saya menyusun laporan berdasarkan data penjualan kuartal ini.',
    )
    expect(threadMessages[0].generationRuns[0].content).toBe(
      'Saya menyusun laporan berdasarkan data penjualan kuartal ini.',
    )
    expect(threadMessages[0].generationRuns[0].artifact).toMatchObject({
      artifactId: created.artifactId,
      kind: 'pdf',
      mimeType: PDF_MIME_TYPE,
      fileSize: pdfBin.fileSize,
    })

    // Authorized download returns exact binary with safe headers
    const downloadRes = await getArtifactVersionRoute({
      request: new Request(
        `http://localhost/api/artifacts/${created.artifactId}/versions/${created.versionId}?download=1`,
      ),
      params: {
        artifactId: created.artifactId,
        versionId: created.versionId,
      },
    })
    expect(downloadRes.status).toBe(200)
    expect(downloadRes.headers.get('Content-Type')).toBe('application/pdf')
    expect(downloadRes.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(downloadRes.headers.get('Cache-Control')).toContain('private')
    expect(downloadRes.headers.get('Content-Disposition')).toContain(
      'attachment;',
    )
    const downloadedBytes = new Uint8Array(await downloadRes.arrayBuffer())
    expect(downloadedBytes.byteLength).toBe(pdfBin.fileSize)
    expect(Buffer.from(downloadedBytes).equals(pdfBin.bytes)).toBe(true)

    // Invalid IDs return 400
    const badIdRes = await getArtifactVersionRoute({
      request: new Request('http://localhost/api/artifacts/not-a-uuid/versions/bad'),
      params: { artifactId: 'not-a-uuid', versionId: 'bad' },
    })
    expect(badIdRes.status).toBe(400)

    // Cross-user download & preview are blocked (404 from scoped ownership query)
    sessionHolder.userId = OWNER_B
    const crossDownloadRes = await getArtifactVersionRoute({
      request: new Request(
        `http://localhost/api/artifacts/${created.artifactId}/versions/${created.versionId}`,
      ),
      params: {
        artifactId: created.artifactId,
        versionId: created.versionId,
      },
    })
    expect(crossDownloadRes.status).toBe(404)

    const crossPreviewRes = await getArtifactVersionPreviewRoute({
      request: new Request(
        `http://localhost/api/artifacts/${created.artifactId}/versions/${created.versionId}/preview`,
      ),
      params: {
        artifactId: created.artifactId,
        versionId: created.versionId,
      },
    })
    expect(crossPreviewRes.status).toBe(404)

    // Verify filename stored has no path traversal
    const [attRow] = await db
      .select({ fileName: attachments.fileName, r2Key: attachments.r2Key })
      .from(attachments)
      .where(eq(attachments.id, created.attachmentId))
    expect(attRow.fileName).not.toContain('..')
    expect(attRow.fileName).not.toContain('/')
    expect(attRow.fileName).not.toContain('"')
    expect(attRow.r2Key).not.toContain('..')

    await db.delete(users).where(inArray(users.id, [OWNER_A, OWNER_B]))
  })
})
