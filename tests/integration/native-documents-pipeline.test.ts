/**
 * @vitest-environment node
 */

import { and, eq } from 'drizzle-orm'
import ExcelJS from 'exceljs'
import JSZip from 'jszip'
import mammoth from 'mammoth'
import postgres from 'postgres'
import { extractText } from 'unpdf'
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
  creditTransactions,
  generationRuns,
  messages,
  modelCatalog,
  modelSettings,
  users,
} from '../../src/lib/db/schema'
import {
  MAX_GENERATED_DOCUMENT_BYTES_PER_CONVERSATION,
  MAX_GENERATED_DOCUMENTS_PER_CONVERSATION,
} from '../../src/lib/documents/limits'
import { GENERATE_DOCUMENT_TOOL_NAME } from '../../src/lib/documents/tool'
import { AppError } from '../../src/lib/utils/errors'
import { migrateIsolatedSchema } from './isolated-schema'

const { rootUrl, schemaName, r2Store, streamMockState } = vi.hoisted(() => {
  const rootUrl = process.env.DATABASE_URL ?? ''
  const schemaName = 'zona_native_docs_pipe_test'
  const scoped = new URL(rootUrl)
  scoped.searchParams.set('options', `-csearch_path=${schemaName},public`)
  process.env.DATABASE_URL = scoped.toString()
  return {
    rootUrl,
    schemaName,
    r2Store: new Map<string, { body: Buffer; contentType: string }>(),
    streamMockState: {
      capturedSystems: [] as string[],
      handlers: [] as Array<(opts: MockStreamOpts) => unknown>,
    },
  }
})

type MockTool = {
  execute?: (input: unknown, options?: unknown) => Promise<unknown>
}

type MockStreamOpts = {
  system?: string
  tools?: Record<string, MockTool>
  abortSignal?: AbortSignal
  onChunk?: (event: { chunk: unknown }) => void
  onFinish?: (event: {
    content: Array<{ type: 'text'; text: string }>
    text: string
    usage: { inputTokens: number; outputTokens: number; totalTokens: number }
    reasoningText?: string
    finishReason: string
  }) => Promise<void>
  onAbort?: () => Promise<void>
}

vi.mock('../../src/lib/r2/client', () => ({
  putObject: vi.fn(
    async (input: {
      bucket: string
      key: string
      body: Uint8Array
      contentType: string
    }) => {
      r2Store.set(input.key, {
        body: Buffer.from(input.body),
        contentType: input.contentType,
      })
    },
  ),
  getObject: vi.fn(async (locator: { bucket: string; key: string }) => {
    const entry = r2Store.get(locator.key)
    if (!entry) throw new Error(`Missing R2 object: ${locator.key}`)
    return { body: entry.body, contentType: entry.contentType }
  }),
  deleteObject: vi.fn(async (locator: { bucket: string; key: string }) => {
    r2Store.delete(locator.key)
  }),
}))

vi.mock('../../src/lib/auth/session', () => ({
  getAuthSession: vi.fn(async (req: Request) => {
    const userId = req.headers.get('x-test-user') ?? 'pipe-user-1'
    return {
      user: { id: userId, email: `${userId}@example.com`, name: userId },
    }
  }),
}))

vi.mock('../../src/lib/ai/9router', () => ({
  nineRouter: vi.fn((routerModelId: string) => ({ routerModelId })),
}))

vi.mock('ai', async () => {
  const actual = await vi.importActual<typeof import('ai')>('ai')
  return {
    ...actual,
    streamText: vi.fn((opts: MockStreamOpts) => {
      const system = String(opts.system ?? '')
      if (system.includes('You generate the short title')) {
        return { text: Promise.resolve('Judul Otomatis') }
      }
      streamMockState.capturedSystems.push(system)
      const handler = streamMockState.handlers.shift()
      if (!handler) {
        throw new Error('Unexpected streamText call with no queued handler')
      }
      return handler(opts)
    }),
  }
})

import { commitNativeDocumentArtifact } from '../../src/server/core/artifact-finalization'
import {
  retryGenerationCore,
  sendCompareMessageCore,
  sendMessageCore,
} from '../../src/server/core/chat'
import { getMessagesCore } from '../../src/server/core/messages'
import { getAttachmentCore } from '../../src/server/functions/files'

const PIPE_USER = 'pipe-user-1'
const TOOL_MODEL_A = 'test-tool-model-a'
const TOOL_MODEL_B = 'test-tool-model-b'
const FENCE_MODEL = 'test-fence-model'

function makeRequest(userId = PIPE_USER, signal?: AbortSignal) {
  return new Request('http://localhost/api/chat', {
    method: 'POST',
    headers: { 'x-test-user': userId },
    signal,
  })
}

async function readSseEvents(
  response: Response,
): Promise<Array<Record<string, unknown>>> {
  const raw = await response.text()
  const events: Array<Record<string, unknown>> = []
  for (const frame of raw.split('\n\n')) {
    const dataLine = frame.split('\n').find((line) => line.startsWith('data: '))
    if (!dataLine) continue
    events.push(JSON.parse(dataLine.slice(6)) as Record<string, unknown>)
  }
  return events
}

function createAsyncStream<T>(
  produce: (push: (item: T) => void) => Promise<void>,
): ReadableStream<T> {
  return new ReadableStream<T>({
    async start(controller) {
      try {
        await produce((item) => controller.enqueue(item))
      } catch (error) {
        controller.error(error)
        return
      }
      try {
        controller.close()
      } catch {}
    },
  })
}

function buildToolCallStreamHandler(params: {
  toolInput: Record<string, unknown>
  prose?: string
  finishReason?: string
}) {
  return (opts: MockStreamOpts) => {
    const prose = params.prose ?? ''
    const finishReason = params.finishReason ?? 'stop'
    const fullStream = createAsyncStream<Record<string, unknown>>(
      async (push) => {
        push({ type: 'tool-input-start' })
        const docTool = opts.tools?.[GENERATE_DOCUMENT_TOOL_NAME]
        if (!docTool?.execute) {
          throw new Error('generate_document tool was not wired')
        }
        await docTool.execute(params.toolInput, {
          abortSignal: opts.abortSignal,
        })
        push({ type: 'tool-result' })
        if (prose) {
          opts.onChunk?.({ chunk: { type: 'text-delta', text: prose } })
          push({ type: 'text-delta', text: prose })
        }
        await opts.onFinish?.({
          content: prose ? [{ type: 'text', text: prose }] : [],
          text: prose,
          usage: { inputTokens: 12, outputTokens: 24, totalTokens: 36 },
          finishReason,
        })
        push({ type: 'finish', finishReason })
      },
    )
    return {
      fullStream,
      content: Promise.resolve(prose ? [{ type: 'text', text: prose }] : []),
      finishReason: Promise.resolve(finishReason),
      text: Promise.resolve(prose),
    }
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

async function insertCatalogModel(params: {
  id: string
  routerModelId: string
  tools: boolean
  structuredOutput: boolean
}) {
  await db.insert(modelCatalog).values({
    id: params.id,
    routerModelId: params.routerModelId,
    displayName: params.id,
    provider: 'test',
    vendor: 'test',
    description: 'Isolated test model',
    intelligenceLevel: 3,
    intelligenceScore: 70,
    intelligenceBars: 3,
    confidence: 'high',
    creditCostMin: 1,
    creditCostMax: 1,
    creditTier: 'balanced',
    accessMode: 'standard',
    capabilityStatus: {
      text: 'supported',
      vision: 'unsupported',
      reasoning: 'unsupported',
      tools: params.tools ? 'supported' : 'unsupported',
      structuredOutput: params.structuredOutput ? 'supported' : 'unsupported',
      files: 'unsupported',
    },
    capabilities: {
      text: true,
      vision: false,
      reasoning: false,
      tools: params.tools,
      structuredOutput: params.structuredOutput,
      files: false,
    },
    searchAliases: [params.id],
    category: 'general',
    speedClass: 'fast',
    routingProfile: 'general',
    routingPriority: 1,
    evaluationStatus: 'verified',
    provenance: 'test',
  })
  await db.insert(modelSettings).values({
    modelId: params.id,
    isActive: true,
    status: 'active',
  })
}

beforeAll(async () => {
  await withRootClient(async (client) => {
    await client.unsafe(`DROP SCHEMA IF EXISTS ${schemaName} CASCADE`)
    await client.unsafe(`CREATE SCHEMA ${schemaName}`)
    await client.unsafe(`SET search_path TO ${schemaName}, public`)
    await migrateIsolatedSchema(client, schemaName)
  })
  await db.insert(users).values({
    id: PIPE_USER,
    email: `${PIPE_USER}@example.com`,
    name: 'Pipeline User',
    credits: 500,
    planId: 'pro',
  })
  await insertCatalogModel({
    id: TOOL_MODEL_A,
    routerModelId: 'router/tool-a',
    tools: true,
    structuredOutput: true,
  })
  await insertCatalogModel({
    id: TOOL_MODEL_B,
    routerModelId: 'router/tool-b',
    tools: true,
    structuredOutput: true,
  })
  await insertCatalogModel({
    id: FENCE_MODEL,
    routerModelId: 'router/fence',
    tools: false,
    structuredOutput: true,
  })
}, 60_000)

afterAll(async () => {
  await withRootClient(async (client) => {
    await client.unsafe(`DROP SCHEMA IF EXISTS ${schemaName} CASCADE`)
  })
})

beforeEach(() => {
  streamMockState.capturedSystems.length = 0
  streamMockState.handlers.length = 0
})

describe.sequential('native documents end-to-end chat pipeline', () => {
  it('generates PDF via sendMessageCore tool call with zero prose without emitting generation-error', async () => {
    const [conv] = await db
      .insert(conversations)
      .values({ userId: PIPE_USER, title: 'PDF No Prose' })
      .returning({ id: conversations.id })

    streamMockState.handlers.push(
      buildToolCallStreamHandler({
        prose: '',
        toolInput: {
          mode: 'create',
          document: {
            format: 'pdf',
            title: 'Laporan Penjualan Q1',
            blocks: [
              { type: 'heading', level: 1, text: 'Ringkasan Penjualan' },
              {
                type: 'paragraph',
                text: 'Pendapatan kuartal pertama naik dua belas persen.',
              },
              {
                type: 'table',
                headers: ['Bulan', 'Total'],
                rows: [
                  ['Januari', '100'],
                  ['Februari', '120'],
                ],
              },
            ],
          },
        },
      }),
    )

    const response = await sendMessageCore({
      data: {
        conversationId: conv.id,
        modelId: TOOL_MODEL_A,
        skillId: 'none',
        content: 'Buatkan laporan penjualan dalam bentuk PDF.',
        enableWebSearch: false,
      },
      request: makeRequest(),
    })

    const events = await readSseEvents(response)
    expect(events.some((e) => e.type === 'generation-error')).toBe(false)
    expect(events.some((e) => e.type === 'generation-finish')).toBe(true)
    const created = events.find((e) => e.type === 'artifact-created')
    expect(created).toBeDefined()
    expect(created?.kind).toBe('pdf')

    const artifactMeta = created?.artifact as {
      attachmentId: string
      mimeType: string
    }
    expect(artifactMeta.mimeType).toBe(PDF_MIME_TYPE)

    const [run] = await db
      .select()
      .from(generationRuns)
      .where(eq(generationRuns.conversationId, conv.id))
    expect(run?.status).toBe('completed')

    const download = await getAttachmentCore({
      data: { id: artifactMeta.attachmentId, download: true },
      request: makeRequest(),
    })
    expect(download.status).toBe(200)
    expect(download.headers.get('Content-Type')).toBe(PDF_MIME_TYPE)
    const pdfBytes = new Uint8Array(await download.arrayBuffer())
    const extracted = await extractText(pdfBytes, { mergePages: true })
    expect(extracted.text).toContain('Ringkasan Penjualan')

    const loaded = await getMessagesCore({
      data: { conversationId: conv.id },
      request: makeRequest(),
    })
    const assistantLoaded = loaded.find((m) => m.role === 'assistant')
    expect(assistantLoaded).toBeDefined()
    expect(
      assistantLoaded?.generationRuns.some((r) => r.artifact?.kind === 'pdf'),
    ).toBe(true)
  })

  it('generates DOCX via structured-text fence fallback without leaking raw fence or emitting generation-error', async () => {
    const [conv] = await db
      .insert(conversations)
      .values({ userId: PIPE_USER, title: 'Fence Fallback DOCX' })
      .returning({ id: conversations.id })

    const fencePayload = JSON.stringify({
      mode: 'create',
      document: {
        format: 'docx',
        title: 'Surat Kerja Sama',
        blocks: [
          { type: 'heading', level: 1, text: 'Surat Kerja Sama' },
          { type: 'paragraph', text: 'Isi kesepakatan awal antara dua pihak.' },
        ],
      },
    })
    const fencedText = `\`\`\`zona-document\n${fencePayload}\n\`\`\``

    streamMockState.handlers.push((opts) => {
      const fullStream = createAsyncStream<Record<string, unknown>>(
        async (push) => {
          opts.onChunk?.({ chunk: { type: 'text-delta', text: fencedText } })
          push({ type: 'text-delta', text: fencedText })
          push({ type: 'finish', finishReason: 'stop' })
          setTimeout(() => {
            void opts.onFinish?.({
              content: [{ type: 'text', text: fencedText }],
              text: fencedText,
              usage: { inputTokens: 10, outputTokens: 20, totalTokens: 30 },
              finishReason: 'stop',
            })
          }, 50)
        },
      )
      return {
        fullStream,
        content: Promise.resolve([{ type: 'text', text: fencedText }]),
        finishReason: Promise.resolve('stop'),
        text: Promise.resolve(fencedText),
      }
    })

    const response = await sendMessageCore({
      data: {
        conversationId: conv.id,
        modelId: FENCE_MODEL,
        skillId: 'none',
        content: 'Buatkan surat kerja sama dalam format Word.',
        enableWebSearch: false,
      },
      request: makeRequest(),
    })

    const events = await readSseEvents(response)
    expect(events.some((e) => e.type === 'generation-error')).toBe(false)
    expect(events.some((e) => e.type === 'generation-finish')).toBe(true)
    const rawText = events
      .filter((e) => e.type === 'text-delta')
      .map((e) => String(e.delta ?? ''))
      .join('')
    expect(rawText).not.toContain('zona-document')

    const created = events.find((e) => e.type === 'artifact-created')
    expect(created?.kind).toBe('docx')
    const artifactMeta = created?.artifact as
      | { attachmentId: string }
      | undefined
    if (!artifactMeta) throw new Error('Expected artifact metadata')
    const res = await getAttachmentCore({
      data: { id: artifactMeta.attachmentId, download: true },
      request: makeRequest(),
    })
    expect(res.headers.get('Content-Type')).toBe(DOCX_MIME_TYPE)
    const buf = Buffer.from(await res.arrayBuffer())
    const zip = await JSZip.loadAsync(buf)
    expect(zip.file('word/document.xml')).not.toBeNull()
    const docxText = await mammoth.extractRawText({ buffer: buf })
    expect(docxText.value).toContain('Isi kesepakatan awal')
  })

  it('injects saved source_spec into system prompt for revision, conversion, and multi-artifact context', async () => {
    const [conv] = await db
      .insert(conversations)
      .values({ userId: PIPE_USER, title: 'Revise And Convert' })
      .returning({ id: conversations.id })

    streamMockState.handlers.push(
      buildToolCallStreamHandler({
        prose: 'Proposal awal dibuat.',
        toolInput: {
          mode: 'create',
          document: {
            format: 'docx',
            title: 'Proposal Proyek Alpha',
            blocks: [
              { type: 'heading', level: 1, text: 'Latar Belakang' },
              {
                type: 'paragraph',
                text: 'Kalimat unik proyek alpha untuk pengujian revisi.',
              },
            ],
          },
        },
      }),
    )

    const createRes = await sendMessageCore({
      data: {
        conversationId: conv.id,
        modelId: TOOL_MODEL_A,
        skillId: 'none',
        content: 'Buat proposal Word untuk Proyek Alpha.',
        enableWebSearch: false,
      },
      request: makeRequest(),
    })
    const createEvents = await readSseEvents(createRes)
    const v1Created = createEvents.find((e) => e.type === 'artifact-created')
    const v1ArtifactId = String(v1Created?.artifactId)
    const v1VersionId = String(v1Created?.versionId)

    streamMockState.handlers.push(
      buildToolCallStreamHandler({
        prose: 'Kesimpulan ditambahkan ke proposal.',
        toolInput: {
          mode: 'revise',
          sourceArtifactId: v1ArtifactId,
          sourceVersionId: v1VersionId,
          changeSummary: 'Tambah bagian kesimpulan',
          document: {
            format: 'docx',
            title: 'Proposal Proyek Alpha',
            blocks: [
              { type: 'heading', level: 1, text: 'Latar Belakang' },
              {
                type: 'paragraph',
                text: 'Kalimat unik proyek alpha untuk pengujian revisi.',
              },
              { type: 'heading', level: 1, text: 'Kesimpulan' },
              { type: 'paragraph', text: 'Proyek siap dilaksanakan.' },
            ],
          },
        },
      }),
    )

    const reviseRes = await sendMessageCore({
      data: {
        conversationId: conv.id,
        modelId: TOOL_MODEL_A,
        skillId: 'none',
        content: 'Tambahkan kesimpulan pada dokumen tadi.',
        enableWebSearch: false,
      },
      request: makeRequest(),
    })
    const reviseEvents = await readSseEvents(reviseRes)
    expect(reviseEvents.some((e) => e.type === 'generation-error')).toBe(false)
    const reviseSystem = streamMockState.capturedSystems.at(-1) ?? ''
    expect(reviseSystem).toContain('<saved_document_spec')
    expect(reviseSystem).toContain(
      'Kalimat unik proyek alpha untuk pengujian revisi.',
    )

    const v2Created = reviseEvents.find((e) => e.type === 'artifact-created')
    expect(v2Created?.artifactId).toBe(v1ArtifactId)
    expect(v2Created?.version).toBe(2)
    const v2VersionId = String(v2Created?.versionId)

    streamMockState.handlers.push(
      buildToolCallStreamHandler({
        prose: 'Versi PDF dari proposal telah dibuat.',
        toolInput: {
          mode: 'convert',
          sourceArtifactId: v1ArtifactId,
          sourceVersionId: v2VersionId,
          document: {
            format: 'pdf',
            title: 'Proposal Proyek Alpha',
            blocks: [
              { type: 'heading', level: 1, text: 'Latar Belakang' },
              { type: 'paragraph', text: 'Proyek siap dilaksanakan.' },
            ],
          },
        },
      }),
    )

    const convertRes = await sendMessageCore({
      data: {
        conversationId: conv.id,
        modelId: TOOL_MODEL_A,
        skillId: 'none',
        content: 'Ubah proposal Word tadi menjadi PDF.',
        enableWebSearch: false,
      },
      request: makeRequest(),
    })
    const convertEvents = await readSseEvents(convertRes)
    expect(convertEvents.some((e) => e.type === 'generation-error')).toBe(false)
    const convertSystem = streamMockState.capturedSystems.at(-1) ?? ''
    expect(convertSystem).toContain('Proyek siap dilaksanakan.')

    const pdfCreated = convertEvents.find((e) => e.type === 'artifact-created')
    expect(pdfCreated?.kind).toBe('pdf')
    expect(pdfCreated?.artifactId).not.toBe(v1ArtifactId)

    streamMockState.handlers.push((opts) => {
      const text =
        'Ada dua file Proposal Proyek Alpha (DOCX dan PDF). Mana yang ingin Anda revisi?'
      const fullStream = createAsyncStream<Record<string, unknown>>(
        async (push) => {
          push({ type: 'text-delta', text })
          await opts.onFinish?.({
            content: [{ type: 'text', text }],
            text,
            usage: { inputTokens: 8, outputTokens: 16, totalTokens: 24 },
            finishReason: 'stop',
          })
          push({ type: 'finish', finishReason: 'stop' })
        },
      )
      return {
        fullStream,
        content: Promise.resolve([{ type: 'text', text }]),
        finishReason: Promise.resolve('stop'),
        text: Promise.resolve(text),
      }
    })

    const ambigRes = await sendMessageCore({
      data: {
        conversationId: conv.id,
        modelId: TOOL_MODEL_A,
        skillId: 'none',
        content: 'Revisi dokumen tadi.',
        enableWebSearch: false,
      },
      request: makeRequest(),
    })
    await readSseEvents(ambigRes)
    const ambigSystem = streamMockState.capturedSystems.at(-1) ?? ''
    expect(ambigSystem).toContain(v1ArtifactId)
    expect(ambigSystem).toContain(String(pdfCreated?.artifactId))
    expect(ambigSystem).toContain('ask the user to clarify')

    const versions = await db
      .select()
      .from(artifactVersions)
      .where(eq(artifactVersions.artifactId, v1ArtifactId))
    expect(versions).toHaveLength(2)
  })

  it('aborts cleanly on mid-generation cancellation without leaving completed native artifacts', async () => {
    const [conv] = await db
      .insert(conversations)
      .values({ userId: PIPE_USER, title: 'Cancel Test' })
      .returning({ id: conversations.id })

    const abortController = new AbortController()
    const [creditsBefore] = await db
      .select({ credits: users.credits })
      .from(users)
      .where(eq(users.id, PIPE_USER))

    let abortFinished: Promise<void> | null = null
    streamMockState.handlers.push((opts) => {
      const fullStream = createAsyncStream<Record<string, unknown>>(
        async () => {
          abortController.abort(new DOMException('Cancelled', 'AbortError'))
          abortFinished = Promise.resolve(opts.onAbort?.())
          await abortFinished
          throw new DOMException('Cancelled', 'AbortError')
        },
      )
      return {
        fullStream,
        content: Promise.resolve([]),
        finishReason: Promise.resolve('error'),
        text: Promise.resolve(''),
      }
    })

    const res = await sendMessageCore({
      data: {
        conversationId: conv.id,
        modelId: TOOL_MODEL_A,
        skillId: 'none',
        content: 'Buatkan laporan PDF yang panjang.',
        enableWebSearch: false,
      },
      request: makeRequest(PIPE_USER, abortController.signal),
    })
    await readSseEvents(res)
    if (abortFinished) await abortFinished

    const convArtifacts = await db
      .select()
      .from(artifacts)
      .where(eq(artifacts.conversationId, conv.id))
    expect(convArtifacts).toHaveLength(0)

    const [cancelRun] = await db
      .select()
      .from(generationRuns)
      .where(eq(generationRuns.conversationId, conv.id))
    expect(cancelRun?.status).toBe('cancelled')

    const refunds = await db
      .select()
      .from(creditTransactions)
      .where(eq(creditTransactions.generationRunId, cancelRun.id))
    expect(refunds.some((t) => t.type === 'refund')).toBe(true)

    const [creditsAfter] = await db
      .select({ credits: users.credits })
      .from(users)
      .where(eq(users.id, PIPE_USER))
    expect(creditsAfter?.credits).toBe(creditsBefore?.credits)
  })

  it('retries a failed native-document generation and commits a valid XLSX workbook', async () => {
    const [conv] = await db
      .insert(conversations)
      .values({ userId: PIPE_USER, title: 'Retry XLSX' })
      .returning({ id: conversations.id })
    await db.insert(messages).values({
      conversationId: conv.id,
      role: 'user',
      content: 'Buatkan spreadsheet anggaran bulanan dengan rumus total.',
    })
    const [failedMsg] = await db
      .insert(messages)
      .values({ conversationId: conv.id, role: 'assistant', content: '' })
      .returning({ id: messages.id })
    const [failedRun] = await db
      .insert(generationRuns)
      .values({
        messageId: failedMsg.id,
        conversationId: conv.id,
        modelId: TOOL_MODEL_A,
        routerModelId: 'router/tool-a',
        skillId: 'none',
        status: 'failed',
      })
      .returning({ id: generationRuns.id })

    streamMockState.handlers.push(
      buildToolCallStreamHandler({
        prose: '',
        toolInput: {
          mode: 'create',
          document: {
            format: 'xlsx',
            title: 'Anggaran Bulanan',
            worksheets: [
              {
                name: 'Pengeluaran',
                columns: [
                  { header: 'Pos' },
                  { header: 'Biaya', numFmt: '"Rp" #,##0' },
                ],
                rows: [
                  ['Sewa', 2000000],
                  ['Makan', 1500000],
                  ['Total', { formula: '=SUM(B2:B3)' }],
                ],
              },
            ],
          },
        },
      }),
    )

    const response = await retryGenerationCore({
      generationId: failedRun.id,
      request: makeRequest(),
    })
    const events = await readSseEvents(response)
    expect(events.some((e) => e.type === 'generation-error')).toBe(false)
    expect(events.some((e) => e.type === 'generation-finish')).toBe(true)

    const created = events.find((e) => e.type === 'artifact-created')
    expect(created?.kind).toBe('xlsx')
    const artifactMeta = created?.artifact as
      | { attachmentId: string }
      | undefined
    if (!artifactMeta) throw new Error('Expected artifact metadata')
    const dl = await getAttachmentCore({
      data: { id: artifactMeta.attachmentId, download: true },
      request: makeRequest(),
    })
    expect(dl.headers.get('Content-Type')).toBe(XLSX_MIME_TYPE)
    const rawBytes = new Uint8Array(await dl.arrayBuffer())
    const zip = await JSZip.loadAsync(rawBytes)
    const workbookXml = await zip.file('xl/workbook.xml')?.async('string')
    expect(workbookXml).toContain('fullCalcOnLoad="1"')
    const copy = new Uint8Array(rawBytes.byteLength)
    copy.set(rawBytes)
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(copy.buffer)
    const sheet = workbook.getWorksheet('Pengeluaran')
    const cellValue = sheet?.getCell('B4').value as { formula?: string }
    expect(cellValue.formula).toBe('SUM(B2:B3)')
  })

  it('generates separate PDF and DOCX artifacts in Compare Mode without overwriting', async () => {
    const [conv] = await db
      .insert(conversations)
      .values({
        userId: PIPE_USER,
        title: 'Compare Native Docs',
        mode: 'compare',
      })
      .returning({ id: conversations.id })

    streamMockState.handlers.push(
      buildToolCallStreamHandler({
        prose: 'PDF dari model A.',
        toolInput: {
          mode: 'create',
          document: {
            format: 'pdf',
            title: 'Ringkasan Model A',
            blocks: [{ type: 'paragraph', text: 'Konten eksklusif model A.' }],
          },
        },
      }),
      buildToolCallStreamHandler({
        prose: 'DOCX dari model B.',
        toolInput: {
          mode: 'create',
          document: {
            format: 'docx',
            title: 'Ringkasan Model B',
            blocks: [{ type: 'paragraph', text: 'Konten eksklusif model B.' }],
          },
        },
      }),
    )

    const response = await sendCompareMessageCore({
      data: {
        conversationId: conv.id,
        modelIds: [TOOL_MODEL_A, TOOL_MODEL_B],
        skillId: 'none',
        content: 'Buatkan ringkasan proyek sebagai file dokumen.',
        enableWebSearch: false,
      },
      request: makeRequest(),
    })
    const events = await readSseEvents(response)
    const createdEvents = events.filter((e) => e.type === 'artifact-created')
    expect(createdEvents).toHaveLength(2)

    const modelAEvent = createdEvents.find((e) => e.modelId === TOOL_MODEL_A)
    const modelBEvent = createdEvents.find((e) => e.modelId === TOOL_MODEL_B)
    expect(modelAEvent).toBeDefined()
    expect(modelBEvent).toBeDefined()
    expect(modelAEvent?.artifactId).not.toBe(modelBEvent?.artifactId)
    expect(modelAEvent?.messageId).not.toBe(modelBEvent?.messageId)
    expect(modelAEvent?.kind).not.toBe(modelBEvent?.kind)

    const convArtifacts = await db
      .select()
      .from(artifacts)
      .where(eq(artifacts.conversationId, conv.id))
    expect(convArtifacts).toHaveLength(2)
  })

  it('enforces cumulative conversation document count and byte storage quotas without leaking R2 objects', async () => {
    const [countConv] = await db
      .insert(conversations)
      .values({ userId: PIPE_USER, title: 'Quota Count Conv' })
      .returning({ id: conversations.id })
    const [countMsg] = await db
      .insert(messages)
      .values({ conversationId: countConv.id, role: 'assistant', content: '' })
      .returning({ id: messages.id })
    const [countRun] = await db
      .insert(generationRuns)
      .values({
        messageId: countMsg.id,
        conversationId: countConv.id,
        modelId: TOOL_MODEL_A,
        routerModelId: 'router/tool-a',
        skillId: 'none',
        status: 'streaming',
      })
      .returning({ id: generationRuns.id })

    for (let i = 0; i < MAX_GENERATED_DOCUMENTS_PER_CONVERSATION; i += 1) {
      const [seedMsg] = await db
        .insert(messages)
        .values({
          conversationId: countConv.id,
          role: 'assistant',
          content: '',
        })
        .returning({ id: messages.id })
      const [seedRun] = await db
        .insert(generationRuns)
        .values({
          messageId: seedMsg.id,
          conversationId: countConv.id,
          modelId: TOOL_MODEL_A,
          routerModelId: 'router/tool-a',
          skillId: 'none',
          status: 'completed',
        })
        .returning({ id: generationRuns.id })
      const [att] = await db
        .insert(attachments)
        .values({
          userId: PIPE_USER,
          conversationId: countConv.id,
          messageId: seedMsg.id,
          fileName: `doc-${i}.pdf`,
          fileSize: 100,
          mimeType: PDF_MIME_TYPE,
          r2Key: `quota/count/${countConv.id}/${i}.pdf`,
          r2Bucket: 'test-bucket',
          processingStatus: 'completed',
        })
        .returning({ id: attachments.id })
      const [art] = await db
        .insert(artifacts)
        .values({
          userId: PIPE_USER,
          conversationId: countConv.id,
          kind: 'pdf',
          title: `Doc ${i}`,
          currentVersionId: null,
        })
        .returning({ id: artifacts.id })
      await db.insert(artifactVersions).values({
        artifactId: art.id,
        conversationId: countConv.id,
        version: 1,
        attachmentId: att.id,
        generationRunId: seedRun.id,
        title: `Doc ${i}`,
        contentSha256: 'a'.repeat(64),
        createdByModelId: TOOL_MODEL_A,
        createdByRouterModelId: 'router/tool-a',
        changeSummary: 'Initial version',
      })
    }

    const r2SizeBeforeCount = r2Store.size
    await expect(
      commitNativeDocumentArtifact({
        mode: 'create',
        userId: PIPE_USER,
        conversationId: countConv.id,
        messageId: countMsg.id,
        generationId: countRun.id,
        kind: 'pdf',
        title: 'Overflow Doc',
        modelId: TOOL_MODEL_A,
        routerModelId: 'router/tool-a',
        fileName: 'overflow.pdf',
        mimeType: PDF_MIME_TYPE,
        sourceSpec: {
          format: 'pdf',
          title: 'Overflow Doc',
          blocks: [{ type: 'paragraph', text: 'Over limit' }],
        },
        bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]),
      }),
    ).rejects.toMatchObject({ status: 413, code: 'ERR-012' })
    expect(r2Store.size).toBe(r2SizeBeforeCount)

    const [byteConv] = await db
      .insert(conversations)
      .values({ userId: PIPE_USER, title: 'Quota Byte Conv' })
      .returning({ id: conversations.id })
    const [byteMsg] = await db
      .insert(messages)
      .values({ conversationId: byteConv.id, role: 'assistant', content: '' })
      .returning({ id: messages.id })
    const [byteRun] = await db
      .insert(generationRuns)
      .values({
        messageId: byteMsg.id,
        conversationId: byteConv.id,
        modelId: TOOL_MODEL_A,
        routerModelId: 'router/tool-a',
        skillId: 'none',
        status: 'streaming',
      })
      .returning({ id: generationRuns.id })
    const [bigSeedMsg] = await db
      .insert(messages)
      .values({ conversationId: byteConv.id, role: 'assistant', content: '' })
      .returning({ id: messages.id })
    const [bigSeedRun] = await db
      .insert(generationRuns)
      .values({
        messageId: bigSeedMsg.id,
        conversationId: byteConv.id,
        modelId: TOOL_MODEL_A,
        routerModelId: 'router/tool-a',
        skillId: 'none',
        status: 'completed',
      })
      .returning({ id: generationRuns.id })
    const [bigAtt] = await db
      .insert(attachments)
      .values({
        userId: PIPE_USER,
        conversationId: byteConv.id,
        messageId: bigSeedMsg.id,
        fileName: 'existing-big.pdf',
        fileSize: MAX_GENERATED_DOCUMENT_BYTES_PER_CONVERSATION - 2,
        mimeType: PDF_MIME_TYPE,
        r2Key: `quota/bytes/${byteConv.id}/big.pdf`,
        r2Bucket: 'test-bucket',
        processingStatus: 'completed',
      })
      .returning({ id: attachments.id })
    const [bigArt] = await db
      .insert(artifacts)
      .values({
        userId: PIPE_USER,
        conversationId: byteConv.id,
        kind: 'pdf',
        title: 'Big Doc',
        currentVersionId: null,
      })
      .returning({ id: artifacts.id })
    await db.insert(artifactVersions).values({
      artifactId: bigArt.id,
      conversationId: byteConv.id,
      version: 1,
      attachmentId: bigAtt.id,
      generationRunId: bigSeedRun.id,
      title: 'Big Doc',
      contentSha256: 'b'.repeat(64),
      createdByModelId: TOOL_MODEL_A,
      createdByRouterModelId: 'router/tool-a',
      changeSummary: 'Initial version',
    })

    const r2SizeBeforeBytes = r2Store.size
    await expect(
      commitNativeDocumentArtifact({
        mode: 'create',
        userId: PIPE_USER,
        conversationId: byteConv.id,
        messageId: byteMsg.id,
        generationId: byteRun.id,
        kind: 'pdf',
        title: 'Byte Overflow',
        modelId: TOOL_MODEL_A,
        routerModelId: 'router/tool-a',
        fileName: 'overflow.pdf',
        mimeType: PDF_MIME_TYPE,
        sourceSpec: {
          format: 'pdf',
          title: 'Byte Overflow',
          blocks: [{ type: 'paragraph', text: 'Over byte limit' }],
        },
        bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]),
      }),
    ).rejects.toMatchObject({ status: 413, code: 'ERR-012' })
    expect(r2Store.size).toBe(r2SizeBeforeBytes)
  })

  it('blocks getAttachmentCore for unready statuses while serving completed and pending attachments', async () => {
    const [conv] = await db
      .insert(conversations)
      .values({ userId: PIPE_USER, title: 'Status Guard Conv' })
      .returning({ id: conversations.id })

    for (const status of [
      'writing',
      'compensating',
      'cleanup_failed',
    ] as const) {
      const key = `status/${status}.pdf`
      r2Store.set(key, {
        body: Buffer.from('%PDF-1.4'),
        contentType: PDF_MIME_TYPE,
      })
      const [att] = await db
        .insert(attachments)
        .values({
          userId: PIPE_USER,
          conversationId: conv.id,
          messageId: null,
          fileName: `${status}.pdf`,
          fileSize: 8,
          mimeType: PDF_MIME_TYPE,
          r2Key: key,
          r2Bucket: 'test-bucket',
          processingStatus: status,
        })
        .returning({ id: attachments.id })
      await expect(
        getAttachmentCore({
          data: { id: att.id },
          request: makeRequest(),
        }),
      ).rejects.toBeInstanceOf(AppError)
      await expect(
        getAttachmentCore({
          data: { id: att.id },
          request: makeRequest(),
        }),
      ).rejects.toMatchObject({ status: 409, code: 'ERR-013' })
    }

    for (const status of ['pending', 'completed'] as const) {
      const key = `status/${status}.pdf`
      r2Store.set(key, {
        body: Buffer.from('%PDF-1.4'),
        contentType: PDF_MIME_TYPE,
      })
      const [att] = await db
        .insert(attachments)
        .values({
          userId: PIPE_USER,
          conversationId: conv.id,
          messageId: null,
          fileName: `${status}.pdf`,
          fileSize: 8,
          mimeType: PDF_MIME_TYPE,
          r2Key: key,
          r2Bucket: 'test-bucket',
          processingStatus: status,
        })
        .returning({ id: attachments.id })
      const res = await getAttachmentCore({
        data: { id: att.id, download: true },
        request: makeRequest(),
      })
      expect(res.status).toBe(200)
    }

    const leftovers = await db
      .select()
      .from(attachments)
      .where(
        and(
          eq(attachments.conversationId, conv.id),
          eq(attachments.processingStatus, 'completed'),
        ),
      )
    expect(leftovers).toHaveLength(1)
  })
})
