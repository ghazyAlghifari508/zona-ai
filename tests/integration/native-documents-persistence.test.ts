/**
 * @vitest-environment node
 */
import { eq, inArray } from 'drizzle-orm'
import ExcelJS from 'exceljs'
import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  DOCX_MIME_TYPE,
  PDF_MIME_TYPE,
  XLSX_MIME_TYPE,
} from '../../src/lib/artifacts/contracts'
import { db } from '../../src/lib/db'
import {
  artifacts,
  artifactVersions,
  attachments,
  conversations,
  generationRuns,
  messages,
  users,
} from '../../src/lib/db/schema'
import { validateGeneratedBinary } from '../../src/lib/documents/binary-validator'
import { generateDocumentBinary } from '../../src/lib/documents/generators/index'
import { parseDocumentSpec } from '../../src/lib/documents/spec'
import { commitNativeDocumentArtifact } from '../../src/server/core/artifact-finalization'
import {
  getOwnedArtifact,
  getOwnedArtifactVersion,
} from '../../src/server/core/artifact-repository'
import { migrateIsolatedSchema } from './isolated-schema'

const { rootUrl, schemaName } = vi.hoisted(() => {
  const rootUrl = process.env.DATABASE_URL ?? ''
  const schemaName = 'zona_native_docs_test'
  const scoped = new URL(rootUrl)
  scoped.searchParams.set('options', `-csearch_path=${schemaName},public`)
  process.env.DATABASE_URL = scoped.toString()
  return { rootUrl, schemaName }
})

const OWNER_A = 'native-docs-owner-a'
const OWNER_B = 'native-docs-owner-b'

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

async function createStreamingRun(conversationId: string, modelId = 'model-a') {
  const [msg] = await db
    .insert(messages)
    .values({ conversationId, role: 'assistant', content: 'Natural prose' })
    .returning({ id: messages.id })
  const [run] = await db
    .insert(generationRuns)
    .values({
      messageId: msg.id,
      conversationId,
      modelId,
      routerModelId: `router/${modelId}`,
      skillId: 'none',
      status: 'streaming',
    })
    .returning({ id: generationRuns.id })
  return { messageId: msg.id, generationId: run.id }
}

describe.sequential('native documents persistence and versioning', () => {
  it('persists PDF/DOCX/XLSX artifacts, supports revision & conversion, and enforces ownership', async () => {
    const store = new Map<string, Uint8Array>()
    const overrides = {
      putObject: async (input: { key: string; body: Uint8Array }) => {
        store.set(input.key, input.body)
      },
      deleteObject: async (locator: { key: string }) => {
        store.delete(locator.key)
      },
    }

    const [conv] = await db
      .insert(conversations)
      .values({ userId: OWNER_A, title: 'Docs Thread' })
      .returning({ id: conversations.id })

    const docxParsed = parseDocumentSpec({
      format: 'docx',
      title: 'Proposal Awal',
      blocks: [{ type: 'paragraph', text: 'Isi awal' }],
    })
    if (!docxParsed.ok) throw new Error('Invalid docx spec')
    const docxBin = await generateDocumentBinary(docxParsed.spec)

    const run1 = await createStreamingRun(conv.id)
    const v1 = await commitNativeDocumentArtifact(
      {
        mode: 'create',
        userId: OWNER_A,
        conversationId: conv.id,
        messageId: run1.messageId,
        generationId: run1.generationId,
        kind: 'docx',
        title: 'Proposal Awal',
        modelId: 'model-a',
        routerModelId: 'router/model-a',
        fileName: docxBin.fileName,
        mimeType: DOCX_MIME_TYPE,
        sourceSpec: docxParsed.spec,
        bytes: docxBin.bytes,
      },
      overrides,
    )
    expect(v1.version).toBe(1)
    expect(v1.kind).toBe('docx')
    expect(v1.mimeType).toBe(DOCX_MIME_TYPE)

    // Leaves generation run streaming so caller's onFinish stores natural prose cleanly.
    const [run1Row] = await db
      .select({ status: generationRuns.status })
      .from(generationRuns)
      .where(eq(generationRuns.id, run1.generationId))
    expect(run1Row.status).toBe('streaming')

    // Cross-user access is blocked
    await expect(
      getOwnedArtifact({ userId: OWNER_B, artifactId: v1.artifactId }),
    ).rejects.toThrow()
    await expect(
      getOwnedArtifactVersion({
        userId: OWNER_B,
        artifactId: v1.artifactId,
        versionId: v1.versionId,
      }),
    ).rejects.toThrow()

    // Revise DOCX v1 -> v2 preserving v1 binary and attachment
    const docxV2Parsed = parseDocumentSpec({
      format: 'docx',
      title: 'Proposal Revisi',
      blocks: [
        { type: 'paragraph', text: 'Isi awal' },
        { type: 'heading', level: 1, text: 'Kesimpulan' },
        { type: 'paragraph', text: 'Tambahan kesimpulan.' },
      ],
    })
    if (!docxV2Parsed.ok) throw new Error('Invalid docx v2 spec')
    const docxV2Bin = await generateDocumentBinary(docxV2Parsed.spec)
    const run2 = await createStreamingRun(conv.id)
    const v2 = await commitNativeDocumentArtifact(
      {
        mode: 'revise',
        userId: OWNER_A,
        conversationId: conv.id,
        messageId: run2.messageId,
        generationId: run2.generationId,
        kind: 'docx',
        title: 'Proposal Revisi',
        modelId: 'model-a',
        routerModelId: 'router/model-a',
        fileName: docxV2Bin.fileName,
        mimeType: DOCX_MIME_TYPE,
        sourceSpec: docxV2Parsed.spec,
        bytes: docxV2Bin.bytes,
        artifactId: v1.artifactId,
        sourceVersionId: v1.versionId,
        expectedCurrentVersionId: v1.versionId,
      },
      overrides,
    )
    expect(v2.artifactId).toBe(v1.artifactId)
    expect(v2.version).toBe(2)
    expect(v2.attachmentId).not.toBe(v1.attachmentId)

    const detail = await getOwnedArtifact({
      userId: OWNER_A,
      artifactId: v1.artifactId,
    })
    expect(detail.versions).toHaveLength(2)
    expect(detail.currentVersionId).toBe(v2.versionId)

    const storedV1 = await getOwnedArtifactVersion({
      userId: OWNER_A,
      artifactId: v1.artifactId,
      versionId: v1.versionId,
    })
    expect(storedV1.sourceSpec).toMatchObject({ format: 'docx' })
    expect(storedV1.contentSha256).toBe(docxBin.sha256)

    // Convert DOCX -> PDF via fork mode
    const pdfParsed = parseDocumentSpec({
      format: 'pdf',
      title: 'Proposal Revisi',
      blocks: [
        { type: 'paragraph', text: 'Isi awal' },
        { type: 'heading', level: 1, text: 'Kesimpulan' },
      ],
    })
    if (!pdfParsed.ok) throw new Error('Invalid pdf spec')
    const pdfBin = await generateDocumentBinary(pdfParsed.spec)
    const run3 = await createStreamingRun(conv.id)
    const pdfConverted = await commitNativeDocumentArtifact(
      {
        mode: 'fork',
        userId: OWNER_A,
        conversationId: conv.id,
        messageId: run3.messageId,
        generationId: run3.generationId,
        kind: 'pdf',
        title: 'Proposal Revisi',
        modelId: 'model-a',
        routerModelId: 'router/model-a',
        fileName: pdfBin.fileName,
        mimeType: PDF_MIME_TYPE,
        sourceSpec: pdfParsed.spec,
        bytes: pdfBin.bytes,
        sourceArtifactId: v1.artifactId,
        sourceVersionId: v2.versionId,
      },
      overrides,
    )
    expect(pdfConverted.artifactId).not.toBe(v1.artifactId)
    expect(pdfConverted.kind).toBe('pdf')
    expect(pdfConverted.version).toBe(1)

    // Compensates storage + attachment row on DB failure (non-streaming run)
    const xlsxParsed = parseDocumentSpec({
      format: 'xlsx',
      title: 'Fail Cleanup',
      worksheets: [{ name: 'Sheet1', columns: [{ header: 'A' }], rows: [[1]] }],
    })
    if (!xlsxParsed.ok) throw new Error('Invalid xlsx spec')
    const xlsxBin = await generateDocumentBinary(xlsxParsed.spec)
    const run4 = await createStreamingRun(conv.id)
    await db
      .update(generationRuns)
      .set({ status: 'failed' })
      .where(eq(generationRuns.id, run4.generationId))
    const keysBefore = store.size
    await expect(
      commitNativeDocumentArtifact(
        {
          mode: 'create',
          userId: OWNER_A,
          conversationId: conv.id,
          messageId: run4.messageId,
          generationId: run4.generationId,
          kind: 'xlsx',
          title: 'Fail Cleanup',
          modelId: 'model-a',
          routerModelId: 'router/model-a',
          fileName: xlsxBin.fileName,
          mimeType: XLSX_MIME_TYPE,
          sourceSpec: xlsxParsed.spec,
          bytes: xlsxBin.bytes,
        },
        overrides,
      ),
    ).rejects.toThrow()
    expect(store.size).toBe(keysBefore)

    const remainingAttachments = await db
      .select({ id: attachments.id })
      .from(attachments)
      .where(eq(attachments.messageId, run4.messageId))
    expect(remainingAttachments).toHaveLength(0)

    // Invalid kind still rejected by DB constraint
    await expect(
      db.insert(artifacts).values({
        userId: OWNER_A,
        conversationId: conv.id,
        kind: 'pptx' as 'pdf',
        title: 'Disallowed',
      }),
    ).rejects.toThrow()

    await db.delete(users).where(inArray(users.id, [OWNER_A, OWNER_B]))
    const leftVersions = await db
      .select({ id: artifactVersions.id })
      .from(artifactVersions)
    expect(leftVersions).toHaveLength(0)
  })

  it('Scenario C: revises an XLSX workbook and retains historical and latest binaries', async () => {
    const OWNER_C = 'native-docs-owner-c'
    await db
      .insert(users)
      .values({ id: OWNER_C, email: `${OWNER_C}@example.com`, name: 'Owner C' })

    const store = new Map<string, Uint8Array>()
    const overrides = {
      putObject: async (input: { key: string; body: Uint8Array }) => {
        store.set(input.key, input.body)
      },
      deleteObject: async (locator: { key: string }) => {
        store.delete(locator.key)
      },
    }

    try {
      const [conv] = await db
        .insert(conversations)
        .values({ userId: OWNER_C, title: 'XLSX Workflow' })
        .returning({ id: conversations.id })

      const januarySheet = {
        name: 'Jan',
        columns: [{ header: 'Item' }, { header: 'Jumlah' }],
        rows: [
          ['Makan', 1000],
          ['Transport', 500],
          ['Internet', 300],
          ['Listrik', 400],
          ['Air', 100],
          ['Sewa', 2000],
        ],
      }

      const spec1 = parseDocumentSpec({
        format: 'xlsx',
        title: 'Pengeluaran Bulanan',
        worksheets: [januarySheet],
      })
      if (!spec1.ok) throw new Error('Invalid XLSX spec v1')
      const bin1 = await generateDocumentBinary(spec1.spec)
      expect(validateGeneratedBinary(bin1.bytes, 'xlsx').ok).toBe(true)

      const run1 = await createStreamingRun(conv.id)
      const v1 = await commitNativeDocumentArtifact(
        {
          mode: 'create',
          userId: OWNER_C,
          conversationId: conv.id,
          messageId: run1.messageId,
          generationId: run1.generationId,
          kind: 'xlsx',
          title: 'Pengeluaran Bulanan',
          modelId: 'model-a',
          routerModelId: 'router/model-a',
          fileName: bin1.fileName,
          mimeType: XLSX_MIME_TYPE,
          sourceSpec: spec1.spec,
          bytes: bin1.bytes,
        },
        overrides,
      )
      expect(v1.version).toBe(1)

      const spec2 = parseDocumentSpec({
        format: 'xlsx',
        title: 'Pengeluaran Bulanan',
        worksheets: [
          januarySheet,
          {
            name: 'Rekap',
            columns: [{ header: 'Total' }],
            rows: [[4300]],
          },
        ],
      })
      if (!spec2.ok) throw new Error('Invalid XLSX spec v2')
      const bin2 = await generateDocumentBinary(spec2.spec)
      expect(validateGeneratedBinary(bin2.bytes, 'xlsx').ok).toBe(true)

      const run2 = await createStreamingRun(conv.id)
      const v2 = await commitNativeDocumentArtifact(
        {
          mode: 'revise',
          userId: OWNER_C,
          conversationId: conv.id,
          messageId: run2.messageId,
          generationId: run2.generationId,
          kind: 'xlsx',
          title: 'Pengeluaran Bulanan',
          modelId: 'model-a',
          routerModelId: 'router/model-a',
          fileName: bin2.fileName,
          mimeType: XLSX_MIME_TYPE,
          sourceSpec: spec2.spec,
          bytes: bin2.bytes,
          artifactId: v1.artifactId,
          sourceVersionId: v1.versionId,
          expectedCurrentVersionId: v1.versionId,
        },
        overrides,
      )
      expect(v2.artifactId).toBe(v1.artifactId)
      expect(v2.version).toBe(2)
      expect(v2.attachmentId).not.toBe(v1.attachmentId)

      const detail = await getOwnedArtifact({
        userId: OWNER_C,
        artifactId: v1.artifactId,
      })
      expect(detail.versions).toHaveLength(2)
      expect(detail.currentVersionId).toBe(v2.versionId)

      const historical = await getOwnedArtifactVersion({
        userId: OWNER_C,
        artifactId: v1.artifactId,
        versionId: v1.versionId,
      })
      const latest = await getOwnedArtifactVersion({
        userId: OWNER_C,
        artifactId: v1.artifactId,
        versionId: v2.versionId,
      })
      expect(historical.sourceSpec).toMatchObject({ format: 'xlsx' })
      expect(latest.sourceSpec).toMatchObject({ format: 'xlsx' })

      const retained = [...store.values()]
      expect(
        retained.some((body) =>
          Buffer.from(body).equals(Buffer.from(bin1.bytes)),
        ),
      ).toBe(true)
      expect(
        retained.some((body) =>
          Buffer.from(body).equals(Buffer.from(bin2.bytes)),
        ),
      ).toBe(true)

      const workbook1 = new ExcelJS.Workbook()
      await workbook1.xlsx.load(Buffer.from(bin1.bytes))
      expect(workbook1.worksheets.map((sheet) => sheet.name)).toEqual(['Jan'])
      const workbook2 = new ExcelJS.Workbook()
      await workbook2.xlsx.load(Buffer.from(bin2.bytes))
      expect(workbook2.worksheets.map((sheet) => sheet.name)).toEqual([
        'Jan',
        'Rekap',
      ])

      const versionAttachments = await db
        .select({ id: attachments.id })
        .from(attachments)
        .where(inArray(attachments.id, [v1.attachmentId, v2.attachmentId]))
      expect(versionAttachments).toHaveLength(2)
    } finally {
      await db.delete(users).where(eq(users.id, OWNER_C))
    }
  })
})
