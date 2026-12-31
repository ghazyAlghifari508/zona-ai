import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ArtifactHeader } from '../../src/components/artifacts/ArtifactHeader'
import DocxPreview from '../../src/components/artifacts/DocxPreview'
import PdfPreview from '../../src/components/artifacts/PdfPreview'
import XlsxPreview from '../../src/components/artifacts/XlsxPreview'
import { getArtifactStatusText } from '../../src/components/chat/ArtifactProgress'
import { FileCard } from '../../src/components/chat/FileCard'
import {
  type ArtifactDescriptor,
  DOCX_MIME_TYPE,
  PDF_MIME_TYPE,
  XLSX_MIME_TYPE,
} from '../../src/lib/artifacts/contracts'

vi.mock('../../src/components/chat/useModelCatalog', () => ({
  useModelCatalog: () => [],
  findCatalogEntry: () => undefined,
}))

const pdfDescriptor: ArtifactDescriptor = {
  artifactId: '11111111-1111-4111-8111-111111111111',
  versionId: 'a0000000-0000-4000-8000-000000000001',
  attachmentId: 'aaaaaaaa-0000-4000-8000-000000000001',
  generationId: '88888888-8888-4888-8888-888888888888',
  kind: 'pdf',
  title: 'Laporan Penjualan',
  fileName: 'Laporan-Penjualan.pdf',
  fileSize: 128 * 1024,
  mimeType: PDF_MIME_TYPE,
  version: 1,
  modelId: 'model-a',
  routerModelId: 'router-a',
}

describe('native document UI', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('renders compact FileCard with format metadata, real size, and icon-only download', () => {
    const onOpen = vi.fn()
    render(<FileCard artifact={pdfDescriptor} onOpen={onOpen} />)

    expect(screen.getByTestId('artifact-file-card').dataset.fileFormat).toBe(
      'pdf',
    )
    expect(screen.getByTestId('artifact-file-name').textContent).toBe(
      'Laporan-Penjualan.pdf',
    )
    expect(screen.getByTestId('artifact-file-size').textContent).toBe('128.0 KB')

    const download = screen.getByRole('link', {
      name: /Download Laporan-Penjualan\.pdf/,
    })
    expect(download.getAttribute('href')).toBe(
      `/api/attachments/${pdfDescriptor.attachmentId}?download=1`,
    )
    expect(download.getAttribute('title')).toBe('Unduh Laporan-Penjualan.pdf')

    fireEvent.click(screen.getByRole('button', { name: /Laporan-Penjualan\.pdf/ }))
    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  it('renders DOCX and XLSX format variants cleanly', () => {
    const { rerender } = render(
      <FileCard
        artifact={{
          ...pdfDescriptor,
          kind: 'docx',
          fileName: 'Surat.docx',
          mimeType: DOCX_MIME_TYPE,
        }}
      />,
    )
    expect(screen.getByTestId('artifact-file-card').dataset.fileFormat).toBe(
      'docx',
    )

    rerender(
      <FileCard
        artifact={{
          ...pdfDescriptor,
          kind: 'xlsx',
          fileName: 'Budget.xlsx',
          mimeType: XLSX_MIME_TYPE,
        }}
      />,
    )
    expect(screen.getByTestId('artifact-file-card').dataset.fileFormat).toBe(
      'xlsx',
    )
  })

  it('hides Copy button in ArtifactHeader for binary documents and keeps version download', () => {
    render(
      <ArtifactHeader
        summary={{
          artifactId: pdfDescriptor.artifactId,
          kind: 'pdf',
          title: pdfDescriptor.title,
          attachmentId: pdfDescriptor.attachmentId,
          fileName: pdfDescriptor.fileName,
          fileSize: pdfDescriptor.fileSize,
          mimeType: PDF_MIME_TYPE,
          modelId: pdfDescriptor.modelId,
          routerModelId: pdfDescriptor.routerModelId,
          currentVersionId: pdfDescriptor.versionId,
          currentVersion: 2,
          versionCount: 2,
          updatedAt: new Date(),
        }}
        versions={[
          {
            versionId: 'v2',
            attachmentId: 'att-v2',
            generationId: pdfDescriptor.generationId,
            title: 'Laporan v2',
            fileName: 'Laporan-v2.pdf',
            fileSize: 2048,
            mimeType: PDF_MIME_TYPE,
            version: 2,
            modelId: 'model-a',
            routerModelId: 'router-a',
            sourceVersionId: 'v1',
            changeSummary: 'Revised',
            createdAt: new Date(),
          },
          {
            versionId: 'v1',
            attachmentId: 'att-v1',
            generationId: pdfDescriptor.generationId,
            title: 'Laporan v1',
            fileName: 'Laporan-v1.pdf',
            fileSize: 1024,
            mimeType: PDF_MIME_TYPE,
            version: 1,
            modelId: 'model-a',
            routerModelId: 'router-a',
            sourceVersionId: null,
            changeSummary: 'Created',
            createdAt: new Date(),
          },
        ]}
        activeVersionId="v1"
        source={undefined}
        onVersionChange={() => {}}
        onCopy={() => {}}
      />,
    )

    expect(screen.queryByTestId('artifact-copy')).toBeNull()
    expect(screen.getByTestId('artifact-header-model').textContent).toContain(
      'PDF',
    )
    expect(screen.getByTestId('artifact-download').getAttribute('href')).toBe(
      '/api/attachments/att-v1?download=1',
    )
  })

  it('provides honest status text for PDF, DOCX, and XLSX phases', () => {
    expect(getArtifactStatusText('pdf', 'generating')).toContain('PDF')
    expect(getArtifactStatusText('docx', 'validating')).toContain('DOCX')
    expect(getArtifactStatusText('xlsx', 'saving')).toContain('XLSX')
    expect(getArtifactStatusText('pdf', 'failed')).toContain('gagal')
  })

  it('renders DocxPreview nodes safely and shows limitation note', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          kind: 'docx',
          fileName: 'Proposal.docx',
          fileSize: 2048,
          truncated: false,
          limitationNote: 'Tata letak dapat sedikit berbeda di Microsoft Word.',
          nodes: [
            { type: 'heading', level: 1, runs: [{ text: 'Latar Belakang' }] },
            {
              type: 'paragraph',
              runs: [{ text: 'Isi ' }, { text: 'tebal', bold: true }],
            },
            {
              type: 'list',
              ordered: true,
              items: [[{ text: 'Langkah satu' }]],
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )

    render(
      <DocxPreview
        artifactId={pdfDescriptor.artifactId}
        versionId={pdfDescriptor.versionId}
        attachmentId={pdfDescriptor.attachmentId}
        fileName="Proposal.docx"
      />,
    )

    await waitFor(() => {
      expect(screen.getByTestId('docx-preview')).toBeTruthy()
    })
    expect(screen.getByRole('heading', { name: 'Latar Belakang' })).toBeTruthy()
    expect(screen.getByText('Langkah satu')).toBeTruthy()
    expect(
      screen.getByText(/Tata letak dapat sedikit berbeda/),
    ).toBeTruthy()
  })

  it('switches XLSX worksheet tabs and reports truncation accurately', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          kind: 'xlsx',
          fileName: 'Budget.xlsx',
          fileSize: 4096,
          truncatedSheets: false,
          sheets: [
            {
              name: 'Pengeluaran',
              totalRows: 241,
              totalColumns: 2,
              displayedRows: 200,
              displayedColumns: 2,
              truncated: true,
              freezeHeader: true,
              hasUncachedFormulas: true,
              columnWidths: [140, 120],
              rows: [
                {
                  rowNumber: 1,
                  cells: [
                    {
                      type: 'text',
                      value: 'Kategori',
                      formatted: 'Kategori',
                      formula: null,
                      align: 'left',
                      bold: true,
                      isHeader: true,
                    },
                    {
                      type: 'text',
                      value: 'Total',
                      formatted: 'Total',
                      formula: null,
                      align: 'right',
                      bold: true,
                      isHeader: true,
                    },
                  ],
                },
                {
                  rowNumber: 2,
                  cells: [
                    {
                      type: 'text',
                      value: 'Total',
                      formatted: 'Total',
                      formula: null,
                      align: 'left',
                      bold: true,
                      isHeader: false,
                    },
                    {
                      type: 'formula',
                      value: null,
                      formatted: '=SUM(B2:B2)',
                      formula: 'SUM(B2:B2)',
                      align: 'right',
                      bold: true,
                      isHeader: false,
                    },
                  ],
                },
              ],
            },
            {
              name: 'Ringkasan',
              totalRows: 1,
              totalColumns: 1,
              displayedRows: 1,
              displayedColumns: 1,
              truncated: false,
              freezeHeader: false,
              hasUncachedFormulas: false,
              columnWidths: [160],
              rows: [
                {
                  rowNumber: 1,
                  cells: [
                    {
                      type: 'text',
                      value: 'Ikhtisar',
                      formatted: 'Ikhtisar',
                      formula: null,
                      align: 'left',
                      bold: false,
                      isHeader: false,
                    },
                  ],
                },
              ],
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )

    render(
      <XlsxPreview
        artifactId={pdfDescriptor.artifactId}
        versionId={pdfDescriptor.versionId}
        attachmentId={pdfDescriptor.attachmentId}
        fileName="Budget.xlsx"
      />,
    )

    await waitFor(() => {
      expect(screen.getByTestId('xlsx-preview')).toBeTruthy()
    })
    expect(screen.getByTestId('xlsx-truncation-notice').textContent).toContain(
      '200 dari 241',
    )
    expect(screen.getByText('=SUM(B2:B2)')).toBeTruthy()

    fireEvent.click(screen.getByRole('tab', { name: 'Ringkasan' }))
    expect(screen.getByText('Ikhtisar')).toBeTruthy()
  })

  it('preserves original download link when PdfPreview fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('Forbidden', { status: 403 }),
    )

    render(
      <PdfPreview
        artifactId={pdfDescriptor.artifactId}
        versionId={pdfDescriptor.versionId}
        attachmentId={pdfDescriptor.attachmentId}
        fileName="Laporan.pdf"
      />,
    )

    await waitFor(() => {
      expect(screen.getByTestId('pdf-preview-error')).toBeTruthy()
    })
    const download = screen.getByRole('link', { name: /Unduh PDF asli/ })
    expect(download.getAttribute('href')).toBe(
      `/api/attachments/${pdfDescriptor.attachmentId}?download=1`,
    )
  })
})
