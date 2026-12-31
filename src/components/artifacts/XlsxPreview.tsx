import { Download } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { XlsxPreviewData } from '@/lib/documents/preview'

type XlsxPreviewProps = {
  artifactId: string
  versionId: string
  attachmentId: string
  fileName: string
}

function columnLetter(indexZeroBased: number): string {
  let n = indexZeroBased + 1
  let label = ''
  while (n > 0) {
    const rem = (n - 1) % 26
    label = String.fromCharCode(65 + rem) + label
    n = Math.floor((n - 1) / 26)
  }
  return label
}

export default function XlsxPreview({
  artifactId,
  versionId,
  attachmentId,
  fileName,
}: XlsxPreviewProps) {
  const [data, setData] = useState<XlsxPreviewData | null>(null)
  const [activeSheetIdx, setActiveSheetIdx] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const downloadUrl = `/api/attachments/${attachmentId}?download=1`

  useEffect(() => {
    let active = true
    const abortController = new AbortController()
    setLoading(true)
    setError(null)
    setData(null)
    setActiveSheetIdx(0)

    const load = async () => {
      try {
        const res = await fetch(
          `/api/artifacts/${artifactId}/versions/${versionId}/preview`,
          { signal: abortController.signal },
        )
        if (!res.ok) {
          throw new Error(
            res.status === 403
              ? 'Anda tidak memiliki akses ke spreadsheet ini.'
              : res.status === 404
                ? 'Versi spreadsheet tidak ditemukan.'
                : 'Pratinjau Excel tidak dapat dimuat.',
          )
        }
        const json = (await res.json()) as XlsxPreviewData
        if (!active) return
        if (json.kind !== 'xlsx' || !Array.isArray(json.sheets)) {
          throw new Error('Format pratinjau XLSX tidak valid.')
        }
        setData(json)
      } catch (err) {
        if (!active) return
        if (err instanceof DOMException && err.name === 'AbortError') return
        setError(
          err instanceof Error && err.message
            ? err.message
            : 'Pratinjau Excel tidak dapat ditampilkan.',
        )
      } finally {
        if (active) setLoading(false)
      }
    }

    void load()
    return () => {
      active = false
      abortController.abort()
    }
  }, [artifactId, versionId])

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <p
          role="status"
          data-testid="xlsx-preview-loading"
          className="text-[13px] text-stone"
        >
          Memuat pratinjau Excel…
        </p>
      </div>
    )
  }

  if (error || !data || data.sheets.length === 0) {
    return (
      <div
        role="alert"
        data-testid="xlsx-preview-error"
        className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center"
      >
        <p className="text-[13px] text-coral">
          {error ?? 'Pratinjau Excel tidak tersedia.'}
        </p>
        <a
          href={downloadUrl}
          download={fileName}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-hairline bg-pure-white px-3 text-[13px] font-medium text-ink hover:bg-paper"
        >
          <Download size={14} aria-hidden="true" />
          Unduh XLSX asli
        </a>
      </div>
    )
  }

  const sheet = data.sheets[activeSheetIdx] ?? data.sheets[0]

  return (
    <div
      data-testid="xlsx-preview"
      className="flex h-full min-h-0 flex-col bg-pure-white"
    >
      {(sheet.truncated ||
        data.truncatedSheets ||
        sheet.hasUncachedFormulas) && (
        <div className="shrink-0 space-y-0.5 border-b border-hairline bg-paper px-3 py-1.5 text-[11.5px] text-stone">
          {sheet.hasUncachedFormulas && (
            <p>
              Rumus ditampilkan dalam sintaks Excel dan dihitung otomatis saat
              dibuka di Microsoft Excel, LibreOffice Calc, atau Google Sheets.
            </p>
          )}
          {(sheet.truncated || data.truncatedSheets) && (
            <p data-testid="xlsx-truncation-notice">
              Menampilkan {sheet.displayedRows} dari {sheet.totalRows} baris dan{' '}
              {sheet.displayedColumns} dari {sheet.totalColumns} kolom. Unduh
              file asli untuk melihat seluruh data.
            </p>
          )}
        </div>
      )}

      <div className="zona-scroll min-h-0 flex-1 overflow-auto">
        <table className="w-max min-w-full border-collapse text-[12.5px]">
          <thead className="sticky top-0 z-10 bg-paper">
            <tr>
              <th
                aria-label="Baris"
                className="sticky left-0 z-20 w-10 border-r border-b border-hairline bg-paper px-1.5 py-1 text-center text-[11px] font-medium text-stone"
              />
              {Array.from({ length: sheet.displayedColumns }, (_, colIdx) => {
                const colLabel = columnLetter(colIdx)
                return (
                  <th
                    key={`col-${colLabel}`}
                    style={{ minWidth: sheet.columnWidths[colIdx] ?? 110 }}
                    className="border-r border-b border-hairline bg-paper px-2 py-1 text-center text-[11px] font-medium text-stone"
                  >
                    {colLabel}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {sheet.rows.map((row) => (
              <tr key={`row-${row.rowNumber}`}>
                <th
                  scope="row"
                  className="sticky left-0 z-[5] border-r border-b border-hairline bg-paper px-1.5 py-1 text-center text-[11px] font-medium text-stone tabular-nums"
                >
                  {row.rowNumber}
                </th>
                {row.cells.map((cell, cellIdx) => {
                  const cellRef = `${columnLetter(cellIdx)}${row.rowNumber}`
                  return (
                    <td
                      key={cellRef}
                      title={cell.formula ? `=${cell.formula}` : undefined}
                      className={`border-r border-b border-hairline px-2.5 py-1.5 whitespace-nowrap ${
                        cell.isHeader
                          ? 'bg-paper/70 font-semibold text-ink'
                          : cell.bold
                            ? 'font-semibold text-ink'
                            : 'text-ink/90'
                      } ${
                        cell.align === 'right'
                          ? 'text-right tabular-nums'
                          : cell.align === 'center'
                            ? 'text-center'
                            : 'text-left'
                      } ${cell.type === 'formula' ? 'font-mono text-[11.5px]' : ''}`}
                    >
                      {cell.formatted ?? ''}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {data.sheets.length > 0 && (
        <div
          role="tablist"
          aria-label="Worksheet tabs"
          className="flex shrink-0 items-center gap-1 overflow-x-auto border-t border-hairline bg-paper px-2 py-1.5"
        >
          {data.sheets.map((entry, idx) => {
            const isActive = idx === activeSheetIdx
            return (
              <button
                key={entry.name}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveSheetIdx(idx)}
                className={`shrink-0 rounded-md px-2.5 py-1 text-[12px] transition-colors ${
                  isActive
                    ? 'border border-hairline bg-pure-white font-semibold text-ink'
                    : 'text-stone hover:bg-ink/5 hover:text-ink'
                }`}
              >
                {entry.name}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
