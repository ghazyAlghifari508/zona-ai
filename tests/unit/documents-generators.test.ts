/**
 * @vitest-environment node
 */
import ExcelJS from 'exceljs'
import JSZip from 'jszip'
import mammoth from 'mammoth'
import { extractText } from 'unpdf'
import { describe, expect, it } from 'vitest'
import {
  inspectZipEntries,
  validateGeneratedBinary,
} from '../../src/lib/documents/binary-validator'
import { generateDocumentBinary } from '../../src/lib/documents/generators/index'
import {
  buildDocxPreview,
  buildXlsxPreview,
  parseSanitizedDocxHtml,
} from '../../src/lib/documents/preview'
import { parseDocumentSpec } from '../../src/lib/documents/spec'

describe('native document generators', () => {
  it('generates a multi-page Unicode PDF with tables and footer page numbers', async () => {
    const longParagraph =
      'Evaluasi kinerja kuartalan mencakup pertumbuhan pelanggan, stabilitas layanan, dan efisiensi biaya operasional. '.repeat(
        18,
      )
    const tableRows = Array.from({ length: 40 }, (_, i) => [
      `Item ${i + 1}`,
      `Wilayah ${i % 4}`,
      `Rp ${(i + 1) * 150000}`,
      'Tercapai ≥ 100% → OK',
    ])

    const parsed = parseDocumentSpec({
      format: 'pdf',
      title: 'Laporan Penjualan Tahunan 2026',
      subtitle: 'Analisis Multi-Halaman & Tabel',
      style: 'report',
      language: 'id',
      footerText: 'Dokumen Uji ZonaLLM',
      blocks: [
        { type: 'heading', level: 1, text: 'Ringkasan Eksekutif' },
        {
          type: 'paragraph',
          text: [
            { text: 'Pertumbuhan pendapatan mencapai ' },
            { text: '28,4%', bold: true },
            { text: ' (simbol Unicode: Rp, €, £, →, ≥, ≤, —).' },
          ],
        },
        { type: 'paragraph', text: longParagraph },
        { type: 'heading', level: 2, text: 'Daftar Transaksi' },
        {
          type: 'table',
          headers: ['Kode', 'Lokasi', 'Nilai', 'Status'],
          rows: tableRows,
        },
        {
          type: 'list',
          ordered: true,
          items: ['Perkuat retensi pelanggan', 'Evaluasi biaya akuisisi'],
        },
      ],
    })
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return

    const generated = await generateDocumentBinary(parsed.spec)
    expect(generated.mimeType).toBe('application/pdf')
    expect(generated.fileName.endsWith('.pdf')).toBe(true)
    expect(generated.bytes.subarray(0, 5).toString('ascii')).toBe('%PDF-')
    expect(validateGeneratedBinary(generated.bytes, 'pdf').ok).toBe(true)

    const extracted = await extractText(new Uint8Array(generated.bytes), {
      mergePages: true,
    })
    expect(extracted.totalPages).toBeGreaterThanOrEqual(2)
    expect(extracted.text).toContain('Laporan Penjualan Tahunan 2026')
    expect(extracted.text).toContain('Item 40')
    expect(extracted.text).toContain('→')
    expect(extracted.text).toContain('≥')
    expect(extracted.text).toContain('€')
    expect(extracted.text).toContain(`Halaman 1 dari ${extracted.totalPages}`)

    // Rejects PDF JavaScript action payload
    const fakeJsPdf = Buffer.from('%PDF-1.7\n/JavaScript (alert(1))\n%%EOF')
    expect(validateGeneratedBinary(fakeJsPdf, 'pdf').ok).toBe(false)
  })

  it('generates an editable OOXML DOCX with semantic headings, lists, and tables', async () => {
    const parsed = parseDocumentSpec({
      format: 'docx',
      title: 'Surat Kerja Sama Strategis',
      style: 'proposal',
      language: 'id',
      blocks: [
        { type: 'heading', level: 1, text: 'Ruang Lingkup' },
        {
          type: 'paragraph',
          text: [
            { text: 'Kerja sama meliputi ' },
            { text: 'integrasi API', bold: true },
            { text: ' dan evaluasi berkala (Unicode: Rp, €, →).' },
          ],
        },
        {
          type: 'list',
          ordered: false,
          items: ['Penyusunan spesifikasi', 'Pengujian keamanan'],
        },
        {
          type: 'table',
          headers: ['Tahap', 'Durasi'],
          rows: [
            ['Persiapan', '1 minggu'],
            ['Implementasi', '3 minggu'],
          ],
        },
      ],
    })
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return

    const generated = await generateDocumentBinary(parsed.spec)
    expect(generated.mimeType).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    )
    expect(generated.fileName.endsWith('.docx')).toBe(true)
    expect(validateGeneratedBinary(generated.bytes, 'docx').ok).toBe(true)

    const zipInfo = inspectZipEntries(generated.bytes)
    expect(zipInfo.ok).toBe(true)
    if (!zipInfo.ok) return
    expect(zipInfo.entries).toContain('[Content_Types].xml')
    expect(zipInfo.entries).toContain('_rels/.rels')
    expect(zipInfo.entries).toContain('word/document.xml')
    expect(zipInfo.entries).toContain('word/numbering.xml')

    const zip = await JSZip.loadAsync(generated.bytes)
    const documentXml = await zip.file('word/document.xml')?.async('string')
    expect(documentXml).toContain('Heading1')
    expect(documentXml).toContain('<w:tbl>')

    const rawText = await mammoth.extractRawText({ buffer: generated.bytes })
    expect(rawText.value).toContain('Ruang Lingkup')
    expect(rawText.value).toContain('integrasi API')
    expect(rawText.value).toContain('Implementasi')
    expect(rawText.value).toContain('→')

    const preview = await buildDocxPreview(
      generated.bytes,
      generated.fileName,
      generated.fileSize,
    )
    expect(preview.kind).toBe('docx')
    expect(preview.nodes.some((n) => n.type === 'heading')).toBe(true)
    expect(preview.nodes.some((n) => n.type === 'table')).toBe(true)
    expect(preview.nodes.some((n) => n.type === 'list')).toBe(true)

    const sanitized = parseSanitizedDocxHtml(
      '<h1>Judul</h1><script>alert(1)</script><style>body{color:red}</style><p onclick="evil()">Aman &amp; bersih</p><iframe src="https://evil.example"></iframe>',
    )
    const serialized = JSON.stringify(sanitized.nodes)
    expect(serialized).toContain('Judul')
    expect(serialized).toContain('Aman & bersih')
    expect(serialized).not.toContain('alert(1)')
    expect(serialized).not.toContain('onclick')
    expect(serialized).not.toContain('evil.example')
  })

  it('generates a multi-sheet XLSX with typed cells, formulas, fullCalcOnLoad, and no injection', async () => {
    const parsed = parseDocumentSpec({
      format: 'xlsx',
      title: 'Pengeluaran Bulanan',
      style: 'financial',
      worksheets: [
        {
          name: 'Pengeluaran',
          columns: [
            { header: 'Kategori', width: 24 },
            { header: 'Tanggal', width: 14 },
            { header: 'Budget', width: 16, numFmt: '"Rp" #,##0' },
            { header: 'Aktual', width: 16, numFmt: '"Rp" #,##0' },
            { header: 'Selisih', width: 16, numFmt: '"Rp" #,##0' },
            { header: 'Sesuai?', width: 10 },
          ],
          rows: [
            [
              'Makanan',
              { type: 'date', value: '2026-12-01' },
              800000,
              750000,
              { formula: 'C2-D2' },
              true,
            ],
            [
              '=CMD|calc!A0',
              { type: 'date', value: '2026-12-05' },
              300000,
              250000,
              { formula: 'C3-D3' },
              true,
            ],
            [
              'Total',
              null,
              { formula: 'SUM(C2:C3)' },
              { formula: 'SUM(D2:D3)' },
              { formula: 'SUM(E2:E3)' },
              null,
            ],
          ],
        },
        {
          name: 'Ringkasan',
          columns: [
            { header: 'Metrik', width: 24 },
            { header: 'Nilai', width: 18, numFmt: '"Rp" #,##0' },
          ],
          rows: [
            ['Total Budget', { formula: 'Pengeluaran!C4' }],
            ['Rata-rata Aktual', { formula: 'AVERAGE(Pengeluaran!D2:D3)' }],
          ],
        },
      ],
    })
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return

    const generated = await generateDocumentBinary(parsed.spec)
    expect(generated.mimeType).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    )
    expect(generated.fileName.endsWith('.xlsx')).toBe(true)
    expect(validateGeneratedBinary(generated.bytes, 'xlsx').ok).toBe(true)

    const zip = await JSZip.loadAsync(generated.bytes)
    const workbookXml = await zip.file('xl/workbook.xml')?.async('string')
    const sheet1Xml = await zip.file('xl/worksheets/sheet1.xml')?.async('string')
    const sharedStringsXml = await zip
      .file('xl/sharedStrings.xml')
      ?.async('string')

    expect(workbookXml).toContain('fullCalcOnLoad="1"')
    expect(sheet1Xml).toContain('<f>SUM(C2:C3)</f>')
    expect(sheet1Xml).not.toMatch(/<f>SUM\(C2:C3\)<\/f><v>/)
    expect(sheet1Xml).not.toContain('CMD|calc')
    expect(sharedStringsXml).toContain('=CMD|calc!A0')

    const wb = new ExcelJS.Workbook()
    const xlsxCopy = new Uint8Array(generated.bytes.byteLength)
    xlsxCopy.set(generated.bytes)
    await wb.xlsx.load(xlsxCopy.buffer)
    expect(wb.worksheets.map((s) => s.name)).toEqual([
      'Pengeluaran',
      'Ringkasan',
    ])
    const s1 = wb.getWorksheet('Pengeluaran')
    expect(s1?.getCell('A3').type).toBe(ExcelJS.ValueType.String)
    expect(s1?.getCell('B2').value).toBeInstanceOf(Date)
    expect(s1?.getCell('C2').value).toBe(800000)
    expect(s1?.getCell('F2').value).toBe(true)
    expect(s1?.getCell('C4').value).toEqual({ formula: 'SUM(C2:C3)' })

    const preview = await buildXlsxPreview(
      generated.bytes,
      generated.fileName,
      generated.fileSize,
    )
    expect(preview.kind).toBe('xlsx')
    expect(preview.sheets).toHaveLength(2)
    expect(preview.sheets[0].hasUncachedFormulas).toBe(true)
    const formulaCell = preview.sheets[0].rows[3]?.cells[2]
    expect(formulaCell?.type).toBe('formula')
    expect(formulaCell?.value).toBeNull()
    expect(formulaCell?.formula).toBe('SUM(C2:C3)')
  })

  it('reports truncation accurately when previewing a large worksheet', async () => {
    const rows = Array.from({ length: 240 }, (_, i) => [`Row ${i + 1}`, i + 1])
    const parsed = parseDocumentSpec({
      format: 'xlsx',
      title: 'Large Sheet',
      worksheets: [
        {
          name: 'Big',
          columns: [{ header: 'Label' }, { header: 'Num' }],
          rows,
        },
      ],
    })
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return

    const generated = await generateDocumentBinary(parsed.spec)
    const preview = await buildXlsxPreview(
      generated.bytes,
      generated.fileName,
      generated.fileSize,
    )
    expect(preview.sheets[0].truncated).toBe(true)
    expect(preview.sheets[0].totalRows).toBe(241)
    expect(preview.sheets[0].displayedRows).toBe(200)
  })
})
