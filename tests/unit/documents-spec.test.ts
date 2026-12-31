import { describe, expect, it } from 'vitest'
import {
  MAX_DOCUMENT_BLOCKS,
  MAX_DOCUMENT_SPEC_BYTES,
  MAX_XLSX_WORKSHEETS,
} from '../../src/lib/documents/limits'
import {
  parseDocumentSpec,
  sanitizeDocumentFilename,
  sanitizeWorksheetName,
} from '../../src/lib/documents/spec'

describe('document specification contracts', () => {
  it('validates a structured PDF/DOCX document with blocks and rich text', () => {
    const result = parseDocumentSpec({
      format: 'docx',
      title: 'Proposal Kerja Sama',
      subtitle: 'Kolaborasi 2027',
      style: 'proposal',
      language: 'id',
      metadata: { author: 'Tim Produk', date: '2026-12-31' },
      blocks: [
        { type: 'heading', level: 1, text: 'Latar Belakang' },
        {
          type: 'paragraph',
          text: [
            { text: 'Dokumen ini memuat ' },
            { text: 'rencana teknis', bold: true },
            { text: '.' },
          ],
        },
        {
          type: 'list',
          ordered: true,
          items: ['Tahap persiapan', 'Tahap implementasi'],
        },
        {
          type: 'table',
          headers: ['Kegiatan', 'Durasi'],
          rows: [
            ['Persiapan', '1 minggu'],
            ['Implementasi', '2 minggu'],
          ],
        },
        { type: 'page-break' },
        {
          type: 'signature-block',
          parties: [{ label: 'Pihak Pertama', name: 'Budi' }],
        },
      ],
    })
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.spec.format).toBe('docx')
      expect(result.spec.title).toBe('Proposal Kerja Sama')
    }
  })

  it('rejects mismatched table row widths', () => {
    const result = parseDocumentSpec({
      format: 'pdf',
      title: 'Bad Table',
      blocks: [
        {
          type: 'table',
          headers: ['A', 'B', 'C'],
          rows: [['only-one', 'only-two']],
        },
      ],
    })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.issues.join(' ')).toContain('expected 3')
    }
  })

  it('enforces max blocks and max spec byte size', () => {
    const tooManyBlocks = Array.from(
      { length: MAX_DOCUMENT_BLOCKS + 1 },
      (_, idx) => ({ type: 'paragraph' as const, text: `Line ${idx}` }),
    )
    expect(
      parseDocumentSpec({
        format: 'pdf',
        title: 'Overflow',
        blocks: tooManyBlocks,
      }).ok,
    ).toBe(false)

    const oversized = parseDocumentSpec({
      format: 'pdf',
      title: 'Huge',
      blocks: [{ type: 'paragraph', text: 'x'.repeat(MAX_DOCUMENT_SPEC_BYTES) }],
    })
    expect(oversized.ok).toBe(false)
  })

  it('validates XLSX workbook limits, date format, and sheet count', () => {
    const badDate = parseDocumentSpec({
      format: 'xlsx',
      title: 'Dates',
      worksheets: [
        {
          name: 'Data',
          columns: [{ header: 'Tanggal' }],
          rows: [[{ type: 'date', value: 'not-a-date' }]],
        },
      ],
    })
    expect(badDate.ok).toBe(false)

    const tooManySheets = parseDocumentSpec({
      format: 'xlsx',
      title: 'Many',
      worksheets: Array.from({ length: MAX_XLSX_WORKSHEETS + 1 }, (_, i) => ({
        name: `Sheet ${i + 1}`,
        columns: [{ header: 'A' }],
        rows: [['ok']],
      })),
    })
    expect(tooManySheets.ok).toBe(false)
  })

  it('sanitizes unsafe filenames and enforces exact format extension', () => {
    expect(sanitizeDocumentFilename('../../evil/report.exe', 'pdf')).toBe(
      'report.exe.pdf',
    )
    expect(sanitizeDocumentFilename('CON', 'docx')).toBe('document-docx.docx')
    expect(sanitizeDocumentFilename('Laporan Q4 "2026".md', 'xlsx')).toBe(
      'Laporan-Q4-2026.xlsx',
    )
    expect(sanitizeDocumentFilename('', 'pdf', 'Rencana Proyek')).toBe(
      'Rencana-Proyek.pdf',
    )
  })

  it('sanitizes and deduplicates worksheet names within 31 chars', () => {
    const used = new Set<string>()
    const first = sanitizeWorksheetName('Budget: 2026/2027 *Final*?', used)
    const second = sanitizeWorksheetName('Budget: 2026/2027 *Final*?', used)
    expect(first.length).toBeLessThanOrEqual(31)
    expect(second.length).toBeLessThanOrEqual(31)
    expect(first).not.toEqual(second)
    expect(first).not.toMatch(/[[\]:*?/\\]/)
  })
})
