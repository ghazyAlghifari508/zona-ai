/**
 * @vitest-environment node
 *
 * Phase 06 bounded real-provider smoke for native document generation.
 * Opt-in with P6_DOC_LIVE_MODEL=<catalog model id>. Uses an isolated database
 * schema and in-memory object storage; never touches real R2 or public schema.
 */

import { eq } from 'drizzle-orm'
import ExcelJS from 'exceljs'
import mammoth from 'mammoth'
import postgres from 'postgres'
import { extractText } from 'unpdf'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  DOCX_MIME_TYPE,
  PDF_MIME_TYPE,
  XLSX_MIME_TYPE,
} from '../../src/lib/artifacts/contracts'
import { db } from '../../src/lib/db'
import { conversations, users } from '../../src/lib/db/schema'
import { validateGeneratedBinary } from '../../src/lib/documents/binary-validator'
import { sendMessageCore } from '../../src/server/core/chat'
import { getAttachmentCore } from '../../src/server/functions/files'
import { migrateIsolatedSchema } from './isolated-schema'

const { rootUrl, schemaName, store, modelId } = vi.hoisted(() => {
  const rootUrl = process.env.DATABASE_URL ?? ''
  const schemaName = 'zona_p6_doc_smoke'
  const modelId = process.env.P6_DOC_LIVE_MODEL
  if (modelId) {
    const scoped = new URL(rootUrl)
    scoped.searchParams.set('options', `-csearch_path=${schemaName},public`)
    process.env.DATABASE_URL = scoped.toString()
  }
  return {
    rootUrl,
    schemaName,
    modelId,
    store: new Map<string, { body: Buffer; contentType: string }>(),
  }
})

vi.mock('../../src/lib/auth/session', () => ({
  getAuthSession: async () => ({
    user: {
      id: 'p6-doc-smoke',
      email: 'p6-doc-smoke@example.test',
      name: 'P6 Doc Smoke',
      banned: false,
    },
  }),
}))

vi.mock('../../src/lib/r2/client', () => ({
  putObject: async (input: {
    key: string
    body: Uint8Array
    contentType: string
  }) => {
    store.set(input.key, {
      body: Buffer.from(input.body),
      contentType: input.contentType,
    })
  },
  getObject: async (input: { key: string }) => {
    const entry = store.get(input.key)
    if (!entry) throw new Error(`Missing smoke object: ${input.key}`)
    return { body: entry.body, contentType: entry.contentType }
  },
  deleteObject: async (input: { key: string }) => {
    store.delete(input.key)
  },
}))

const USER = 'p6-doc-smoke'

type SmokeEvent = Record<string, unknown>

async function readSseEvents(response: Response): Promise<SmokeEvent[]> {
  const raw = await response.text()
  const events: SmokeEvent[] = []
  for (const frame of raw.split('\n\n')) {
    const line = frame
      .split('\n')
      .find((candidate) => candidate.startsWith('data: '))
    if (!line) continue
    const payload = line.slice(6)
    if (!payload || payload === '[DONE]') continue
    events.push(JSON.parse(payload) as SmokeEvent)
  }
  return events
}

function smokeRequest(): Request {
  return new Request('http://localhost/api/chat', {
    method: 'POST',
    headers: { 'x-test-user': USER },
  })
}

describe.skipIf(!modelId)(
  'real provider Phase 06 native document smoke (PDF, DOCX, XLSX)',
  () => {
    beforeAll(async () => {
      const root = postgres(rootUrl, { max: 1 })
      try {
        await root.unsafe(`CREATE SCHEMA ${schemaName}`)
        await root.unsafe(`SET search_path TO ${schemaName}, public`)
        await migrateIsolatedSchema(root, schemaName)
        await root`insert into model_catalog select * from public.model_catalog where id = ${modelId ?? ''} on conflict (id) do nothing`
        await root`insert into model_settings (model_id,is_active,status) select model_id,is_active,status from public.model_settings where model_id = ${modelId ?? ''} on conflict (model_id) do update set is_active=excluded.is_active,status=excluded.status`
      } finally {
        await root.end()
      }
      await db.insert(users).values({
        id: USER,
        email: `${USER}@example.test`,
        name: 'P6 Doc Smoke',
        credits: 500,
        planId: 'pro',
      })
    }, 120_000)

    afterAll(async () => {
      const root = postgres(rootUrl, { max: 1 })
      try {
        await root.unsafe(`DROP SCHEMA IF EXISTS ${schemaName} CASCADE`)
      } finally {
        await root.end()
      }
    })

    async function generateDocument(params: {
      format: 'pdf' | 'docx' | 'xlsx'
      prompt: string
    }) {
      const [conversation] = await db
        .insert(conversations)
        .values({
          userId: USER,
          title: `P6 ${params.format} smoke`,
          mode: 'normal',
        })
        .returning({ id: conversations.id })

      const before = (
        await db
          .select({ credits: users.credits })
          .from(users)
          .where(eq(users.id, USER))
      )[0]?.credits

      const response = await sendMessageCore({
        data: {
          conversationId: conversation.id,
          modelId: modelId ?? '',
          skillId: 'none',
          content: params.prompt,
          enableWebSearch: false,
        },
        request: smokeRequest(),
      })

      const events = await readSseEvents(response)
      const errors = events.filter((event) => event.type === 'generation-error')
      expect(
        errors,
        `generation-error events: ${JSON.stringify(errors)}`,
      ).toHaveLength(0)
      expect(events.some((event) => event.type === 'generation-finish')).toBe(
        true,
      )

      const created = events.find((event) => event.type === 'artifact-created')
      if (created?.type !== 'artifact-created') {
        throw new Error(
          `No artifact-created for ${params.format}: ${JSON.stringify(
            events.filter((event) => event.type === 'artifact-error'),
          )}`,
        )
      }
      expect(created.kind).toBe(params.format)
      const artifact = created.artifact as
        | { attachmentId: string; mimeType: string; fileName: string }
        | undefined
      if (!artifact) throw new Error('artifact metadata missing')

      const download = await getAttachmentCore({
        data: { id: artifact.attachmentId, download: true },
        request: smokeRequest(),
      })
      expect(download.status).toBe(200)
      const bytes = new Uint8Array(await download.arrayBuffer())

      const validation = validateGeneratedBinary(bytes, params.format)
      expect(
        validation.ok ? null : validation.reason,
        `binary validation failed for ${params.format}`,
      ).toBeNull()

      const after = (
        await db
          .select({ credits: users.credits })
          .from(users)
          .where(eq(users.id, USER))
      )[0]?.credits
      expect(typeof before).toBe('number')
      expect(typeof after).toBe('number')
      expect((after ?? 0) < (before ?? 0)).toBe(true)

      return { bytes, artifact, download, events }
    }

    it('generates a valid readable PDF through the chat pipeline', async () => {
      const { bytes, artifact, download } = await generateDocument({
        format: 'pdf',
        prompt:
          'Buatkan dokumen PDF satu sampai dua halaman berisi ringkasan rencana kerja tim produk: judul, tiga bagian, dan satu tabel sederhana. Konten konkret dalam Bahasa Indonesia.',
      })
      expect(artifact.mimeType).toBe(PDF_MIME_TYPE)
      expect(download.headers.get('Content-Type')).toContain('pdf')
      expect(bytes.slice(0, 5)).toEqual(new TextEncoder().encode('%PDF-'))
      const extracted = await extractText(bytes, { mergePages: true })
      expect(extracted.text.trim().length).toBeGreaterThan(120)
    }, 300_000)

    it('generates a valid readable DOCX through the chat pipeline', async () => {
      const { bytes, artifact, download } = await generateDocument({
        format: 'docx',
        prompt:
          'Buatkan dokumen Word (.docx) berupa surat pengajuan singkat dengan judul, tiga paragraf, dan satu tabel jadwal. Konten konkret dalam Bahasa Indonesia.',
      })
      expect(artifact.mimeType).toBe(DOCX_MIME_TYPE)
      expect(download.headers.get('Content-Type')).toContain('wordprocessingml')
      const zip = await import('jszip').then((module) =>
        module.default.loadAsync(bytes),
      )
      expect(zip.file('word/document.xml')).not.toBeNull()
      const text = await mammoth.extractRawText({
        buffer: Buffer.from(bytes),
      })
      expect(text.value.trim().length).toBeGreaterThan(120)
    }, 300_000)

    it('generates a valid readable XLSX through the chat pipeline', async () => {
      const { bytes, artifact, download } = await generateDocument({
        format: 'xlsx',
        prompt:
          'Buatkan spreadsheet Excel (.xlsx) pengeluaran bulanan dengan satu sheet berisi header kolom, minimal enam baris data, dan satu baris total. Angka yang masuk akal.',
      })
      expect(artifact.mimeType).toBe(XLSX_MIME_TYPE)
      expect(download.headers.get('Content-Type')).toContain('spreadsheetml')
      const workbook = new ExcelJS.Workbook()
      await workbook.xlsx.load(Buffer.from(bytes))
      expect(workbook.worksheets.length).toBeGreaterThanOrEqual(1)
      const sheet = workbook.worksheets[0]
      let nonEmptyCells = 0
      sheet.eachRow((row) => {
        row.eachCell((cell) => {
          if (
            cell.value !== null &&
            cell.value !== undefined &&
            cell.value !== ''
          )
            nonEmptyCells += 1
        })
      })
      expect(nonEmptyCells).toBeGreaterThan(8)
    }, 300_000)
  },
)
