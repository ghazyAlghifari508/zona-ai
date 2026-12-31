import { Download } from 'lucide-react'
import { Fragment, type ReactNode, useEffect, useState } from 'react'
import type { DocxPreviewData, PreviewInlineRun } from '@/lib/documents/preview'

type DocxPreviewProps = {
  artifactId: string
  versionId: string
  attachmentId: string
  fileName: string
}

function renderRuns(runs: PreviewInlineRun[], keyPrefix: string): ReactNode {
  return runs.map((run, idx) => {
    const key = `${keyPrefix}-${idx}`
    let content: ReactNode = run.text
    if (run.code) {
      content = (
        <code className="rounded bg-paper px-1 py-0.5 font-mono text-[12px]">
          {content}
        </code>
      )
    }
    if (run.bold) content = <strong>{content}</strong>
    if (run.italic) content = <em>{content}</em>
    if (run.underline) content = <u>{content}</u>
    return <Fragment key={key}>{content}</Fragment>
  })
}

export default function DocxPreview({
  artifactId,
  versionId,
  attachmentId,
  fileName,
}: DocxPreviewProps) {
  const [data, setData] = useState<DocxPreviewData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const downloadUrl = `/api/attachments/${attachmentId}?download=1`

  useEffect(() => {
    let active = true
    const abortController = new AbortController()
    setLoading(true)
    setError(null)
    setData(null)

    const load = async () => {
      try {
        const res = await fetch(
          `/api/artifacts/${artifactId}/versions/${versionId}/preview`,
          { signal: abortController.signal },
        )
        if (!res.ok) {
          throw new Error(
            res.status === 403
              ? 'Anda tidak memiliki akses ke dokumen ini.'
              : res.status === 404
                ? 'Versi dokumen tidak ditemukan.'
                : 'Pratinjau Word tidak dapat dimuat.',
          )
        }
        const json = (await res.json()) as DocxPreviewData
        if (!active) return
        if (json.kind !== 'docx' || !Array.isArray(json.nodes)) {
          throw new Error('Format pratinjau DOCX tidak valid.')
        }
        setData(json)
      } catch (err) {
        if (!active) return
        if (err instanceof DOMException && err.name === 'AbortError') return
        setError(
          err instanceof Error && err.message
            ? err.message
            : 'Pratinjau Word tidak dapat ditampilkan.',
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
          data-testid="docx-preview-loading"
          className="text-[13px] text-stone"
        >
          Memuat pratinjau Word…
        </p>
      </div>
    )
  }

  if (error || !data) {
    return (
      <div
        role="alert"
        data-testid="docx-preview-error"
        className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center"
      >
        <p className="text-[13px] text-coral">
          {error ?? 'Pratinjau Word tidak tersedia.'}
        </p>
        <a
          href={downloadUrl}
          download={fileName}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-hairline bg-pure-white px-3 text-[13px] font-medium text-ink hover:bg-paper"
        >
          <Download size={14} aria-hidden="true" />
          Unduh DOCX asli
        </a>
      </div>
    )
  }

  return (
    <div
      data-testid="docx-preview"
      className="zona-scroll h-full min-h-0 overflow-auto bg-paper p-4"
    >
      <article className="mx-auto max-w-[740px] rounded-xl border border-hairline bg-pure-white px-6 py-7 text-ink sm:px-9 sm:py-9">
        <div className="space-y-3 text-[14px] leading-relaxed">
          {data.nodes.map((node, index) => {
            const key = `docx-node-${index}`
            if (node.type === 'heading') {
              if (node.level === 1) {
                return (
                  <h1
                    key={key}
                    className="mt-4 border-b border-hairline pb-1 text-[20px] font-bold leading-snug text-ink first:mt-0"
                  >
                    {renderRuns(node.runs, key)}
                  </h1>
                )
              }
              if (node.level === 2) {
                return (
                  <h2
                    key={key}
                    className="mt-3 text-[16px] font-bold leading-snug text-ink"
                  >
                    {renderRuns(node.runs, key)}
                  </h2>
                )
              }
              return (
                <h3
                  key={key}
                  className="mt-2.5 text-[14.5px] font-semibold leading-snug text-ink"
                >
                  {renderRuns(node.runs, key)}
                </h3>
              )
            }
            if (node.type === 'paragraph') {
              return (
                <p key={key} className="whitespace-pre-wrap text-ink/90">
                  {renderRuns(node.runs, key)}
                </p>
              )
            }
            if (node.type === 'hr') {
              return <hr key={key} className="my-3 border-hairline" />
            }
            if (node.type === 'list') {
              const ListTag = node.ordered ? 'ol' : 'ul'
              return (
                <ListTag
                  key={key}
                  className={`space-y-1 pl-5 text-ink/90 ${
                    node.ordered ? 'list-decimal' : 'list-disc'
                  }`}
                >
                  {node.items.map((itemRuns, itemIdx) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: static read-only preview parsed from immutable binary
                    <li key={`${key}-li-${itemIdx}`}>
                      {renderRuns(itemRuns, `${key}-li-${itemIdx}`)}
                    </li>
                  ))}
                </ListTag>
              )
            }
            return (
              <div key={key} className="overflow-x-auto py-1">
                <table className="w-full border-collapse text-[13px]">
                  <tbody>
                    {node.rows.map((row, rowIdx) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: static read-only preview parsed from immutable binary
                      <tr key={`${key}-tr-${rowIdx}`}>
                        {row.cells.map((cell, cellIdx) => {
                          const CellTag = row.isHeader ? 'th' : 'td'
                          return (
                            <CellTag
                              // biome-ignore lint/suspicious/noArrayIndexKey: static read-only preview parsed from immutable binary
                              key={`${key}-tr-${rowIdx}-td-${cellIdx}`}
                              colSpan={cell.colSpan}
                              className={`border-b border-hairline px-2.5 py-1.5 text-left align-top whitespace-pre-wrap ${
                                row.isHeader
                                  ? 'bg-paper font-semibold text-ink'
                                  : 'text-ink/90'
                              }`}
                            >
                              {renderRuns(
                                cell.runs,
                                `${key}-tr-${rowIdx}-td-${cellIdx}`,
                              )}
                            </CellTag>
                          )
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          })}
        </div>

        {data.truncated && (
          <p className="mt-5 border-t border-hairline pt-3 text-[12px] text-stone">
            Sebagian konten dokumen tidak ditampilkan di pratinjau. Unduh file
            DOCX asli untuk membaca dokumen lengkap.
          </p>
        )}
        <p className="mt-4 border-t border-hairline pt-3 text-[11.5px] text-stone">
          {data.limitationNote}
        </p>
      </article>
    </div>
  )
}
