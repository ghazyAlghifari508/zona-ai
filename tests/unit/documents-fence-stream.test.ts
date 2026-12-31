import { describe, expect, it, vi } from 'vitest'
import {
  createDocumentFenceInterceptor,
  stripDocumentFenceFromText,
} from '../../src/lib/documents/fence-stream'
import {
  createDocumentToolController,
  readGenerateDocumentInput,
} from '../../src/lib/documents/tool'

describe('document fence stream interceptor', () => {
  it('passes normal chat prose and regular code fences untouched', () => {
    const emitted: string[] = []
    let sawComplete = false
    const interceptor = createDocumentFenceInterceptor({
      onText: (delta) => emitted.push(delta),
      onFenceStart: () => {},
      onFenceComplete: () => {
        sawComplete = true
      },
      onFenceOverflow: () => {},
    })

    const sample =
      'Perbedaan PDF dan Word sangat jelas.\n```json\n{"a":1}\n```\nSelesai.'
    interceptor.push(sample)
    interceptor.flush()

    expect(emitted.join('')).toBe(sample)
    expect(sawComplete).toBe(false)
    expect(interceptor.hasSawFence()).toBe(false)
  })

  it('strips zona-document fenced JSON across arbitrary chunk boundaries', () => {
    const emitted: string[] = []
    let detectedFormat: string | null = null
    let capturedJson = ''
    const interceptor = createDocumentFenceInterceptor({
      onText: (delta) => emitted.push(delta),
      onFenceStart: () => {},
      onFormatDetected: (fmt) => {
        detectedFormat = fmt
      },
      onFenceComplete: (raw) => {
        capturedJson = raw
      },
      onFenceOverflow: () => {},
    })

    const full =
      'Saya menyusun laporan ini.\n```zona-document\n{"mode":"create","document":{"format":"xlsx","title":"Budget","worksheets":[]}}\n```\nSilakan periksa.'
    for (let i = 0; i < full.length; i += 7) {
      interceptor.push(full.slice(i, i + 7))
    }
    interceptor.flush()

    const visible = emitted.join('')
    expect(visible).toContain('Saya menyusun laporan ini.')
    expect(visible).toContain('Silakan periksa.')
    expect(visible).not.toContain('zona-document')
    expect(visible).not.toContain('"worksheets"')
    expect(detectedFormat).toBe('xlsx')
    expect(JSON.parse(capturedJson)).toMatchObject({ mode: 'create' })
    expect(stripDocumentFenceFromText(full)).toBe(
      'Saya menyusun laporan ini.\nSilakan periksa.',
    )
  })

  it('triggers overflow callback when fenced JSON exceeds maxBytes', () => {
    let overflowed = false
    let completed = false
    const interceptor = createDocumentFenceInterceptor({
      maxBytes: 64,
      onText: () => {},
      onFenceStart: () => {},
      onFenceComplete: () => {
        completed = true
      },
      onFenceOverflow: () => {
        overflowed = true
      },
    })

    interceptor.push(`\`\`\`zona-document\n${'a'.repeat(120)}\n\`\`\`\n`)
    interceptor.flush()

    expect(overflowed).toBe(true)
    expect(completed).toBe(false)
    expect(interceptor.isOversize()).toBe(true)
  })
})

describe('generate_document tool controller', () => {
  it('enforces required source IDs for revise and convert modes', () => {
    const missing = readGenerateDocumentInput({
      mode: 'revise',
      document: {
        format: 'pdf',
        title: 'Test',
        blocks: [{ type: 'paragraph', text: 'Body' }],
      },
    })
    expect(missing.ok).toBe(false)

    const direct = readGenerateDocumentInput({
      format: 'pdf',
      title: 'Direct Spec',
      blocks: [{ type: 'paragraph', text: 'Body' }],
    })
    expect(direct.ok).toBe(true)
  })

  it('bounds correction attempts to 1 and prevents duplicate documents per run', async () => {
    const events: string[] = []
    const onGenerate = vi.fn().mockResolvedValue({
      artifactId: '10000000-0000-4000-8000-000000000001',
      versionId: '10000000-0000-4000-8000-000000000002',
      attachmentId: '10000000-0000-4000-8000-000000000003',
      generationId: '10000000-0000-4000-8000-000000000004',
      kind: 'pdf',
      title: 'Report',
      fileName: 'Report.pdf',
      fileSize: 4096,
      mimeType: 'application/pdf',
      version: 1,
      modelId: 'm1',
      routerModelId: 'r1',
    })

    const controller = createDocumentToolController({
      generationId: '10000000-0000-4000-8000-000000000004',
      modelId: 'm1',
      onEvent: (ev) => events.push(`${ev.type}:${'phase' in ev ? ev.phase : ''}`),
      onGenerate,
    })

    const firstInvalid = await controller.executeRaw({ mode: 'create', document: {} })
    expect(firstInvalid.ok).toBe(false)
    if (!firstInvalid.ok) expect(firstInvalid.retryAllowed).toBe(true)

    const valid = await controller.executeRaw({
      mode: 'create',
      document: {
        format: 'pdf',
        title: 'Report',
        blocks: [{ type: 'paragraph', text: 'Body' }],
      },
    })
    expect(valid.ok).toBe(true)
    expect(onGenerate).toHaveBeenCalledTimes(1)

    const second = await controller.executeRaw({
      mode: 'create',
      document: {
        format: 'pdf',
        title: 'Second',
        blocks: [{ type: 'paragraph', text: 'Other' }],
      },
    })
    expect(second.ok).toBe(false)
    expect(onGenerate).toHaveBeenCalledTimes(1)
  })
})
