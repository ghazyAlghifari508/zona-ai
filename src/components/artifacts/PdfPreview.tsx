import {
  ChevronLeft,
  ChevronRight,
  Download,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

type PdfPreviewProps = {
  artifactId: string
  versionId: string
  attachmentId: string
  fileName: string
}

type PdfDocumentLoadingTask = {
  promise: Promise<PdfDocumentProxy>
  destroy(): Promise<void>
}

type PdfDocumentProxy = {
  numPages: number
  cleanup(): Promise<void>
  getPage(pageNumber: number): Promise<{
    getViewport(params: { scale: number }): { width: number; height: number }
    render(params: {
      canvas: HTMLCanvasElement
      canvasContext: CanvasRenderingContext2D
      viewport: { width: number; height: number }
    }): { promise: Promise<void>; cancel?: () => void }
  }>
}

export default function PdfPreview({
  artifactId,
  versionId,
  attachmentId,
  fileName,
}: PdfPreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [pdfDoc, setPdfDoc] = useState<PdfDocumentProxy | null>(null)
  const [pageNumber, setPageNumber] = useState(1)
  const [numPages, setNumPages] = useState(0)
  const [scale, setScale] = useState(1.1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const downloadUrl = `/api/attachments/${attachmentId}?download=1`

  useEffect(() => {
    let active = true
    let loadingTask: PdfDocumentLoadingTask | null = null
    const abortController = new AbortController()

    setLoading(true)
    setError(null)
    setPdfDoc(null)
    setNumPages(0)
    setPageNumber(1)

    const load = async () => {
      try {
        const [pdfjs, workerModule, response] = await Promise.all([
          import('pdfjs-dist'),
          import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
          fetch(`/api/artifacts/${artifactId}/versions/${versionId}`, {
            signal: abortController.signal,
            headers: { Accept: 'application/pdf' },
          }),
        ])
        if (!response.ok) {
          throw new Error(
            response.status === 403
              ? 'Anda tidak memiliki akses ke dokumen ini.'
              : response.status === 404
                ? 'Versi dokumen tidak ditemukan.'
                : 'Gagal memuat file PDF.',
          )
        }
        const bytes = new Uint8Array(await response.arrayBuffer())
        if (!active) return

        pdfjs.GlobalWorkerOptions.workerSrc = workerModule.default
        const task = pdfjs.getDocument({
          data: bytes,
          useSystemFonts: false,
        }) as unknown as PdfDocumentLoadingTask
        loadingTask = task
        const doc = await task.promise
        if (!active) {
          await task.destroy()
          return
        }
        setPdfDoc(doc)
        setNumPages(doc.numPages)
        setPageNumber(1)
      } catch (err) {
        if (!active) return
        if (err instanceof DOMException && err.name === 'AbortError') return
        setError(
          err instanceof Error && err.message
            ? err.message
            : 'Pratinjau PDF tidak dapat ditampilkan.',
        )
      } finally {
        if (active) setLoading(false)
      }
    }

    void load()
    return () => {
      active = false
      abortController.abort()
      if (loadingTask) {
        void loadingTask.destroy().catch(() => {})
      }
    }
  }, [artifactId, versionId])

  useEffect(() => {
    if (
      !pdfDoc ||
      !canvasRef.current ||
      pageNumber < 1 ||
      pageNumber > numPages
    ) {
      return
    }
    let cancelled = false
    let activeRender: { cancel?: () => void } | null = null

    const renderPage = async () => {
      try {
        const page = await pdfDoc.getPage(pageNumber)
        if (cancelled || !canvasRef.current) return
        const canvas = canvasRef.current
        const context = canvas.getContext('2d')
        if (!context) {
          setError('Canvas browser tidak tersedia untuk menampilkan PDF.')
          return
        }
        const viewport = page.getViewport({ scale })
        const dpr = Math.min(window.devicePixelRatio || 1, 2)
        canvas.width = Math.floor(viewport.width * dpr)
        canvas.height = Math.floor(viewport.height * dpr)
        canvas.style.width = `${Math.floor(viewport.width)}px`
        canvas.style.height = `${Math.floor(viewport.height)}px`
        context.setTransform(dpr, 0, 0, dpr, 0, 0)
        const renderTask = page.render({
          canvas,
          canvasContext: context,
          viewport,
        })
        activeRender = renderTask
        await renderTask.promise
      } catch (err) {
        if (cancelled) return
        if (
          err instanceof Error &&
          err.name === 'RenderingCancelledException'
        ) {
          return
        }
        setError('Halaman PDF gagal dirender.')
      }
    }

    void renderPage()
    return () => {
      cancelled = true
      activeRender?.cancel?.()
    }
  }, [pdfDoc, pageNumber, numPages, scale])

  if (error) {
    return (
      <div
        role="alert"
        data-testid="pdf-preview-error"
        className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center"
      >
        <p className="text-[13px] text-coral">{error}</p>
        <a
          href={downloadUrl}
          download={fileName}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-hairline bg-pure-white px-3 text-[13px] font-medium text-ink hover:bg-paper"
        >
          <Download size={14} aria-hidden="true" />
          Unduh PDF asli
        </a>
      </div>
    )
  }

  return (
    <div
      data-testid="pdf-preview"
      className="flex h-full min-h-0 flex-col bg-paper"
    >
      <div className="zona-scroll flex min-h-0 flex-1 justify-center overflow-auto p-4">
        {loading ? (
          <p
            role="status"
            data-testid="pdf-preview-loading"
            className="self-center text-[13px] text-stone"
          >
            Memuat pratinjau PDF…
          </p>
        ) : (
          <canvas
            ref={canvasRef}
            aria-label={`Halaman ${pageNumber} dari ${numPages} — ${fileName}`}
            className="h-fit max-w-none rounded border border-hairline bg-white"
          />
        )}
      </div>

      {numPages > 0 && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-hairline bg-pure-white px-3 py-1.5 text-[12px] text-stone">
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Halaman sebelumnya"
              title="Halaman sebelumnya"
              disabled={pageNumber <= 1}
              onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
              className="inline-flex h-7 w-7 items-center justify-center rounded border border-hairline bg-pure-white text-ink hover:bg-paper disabled:opacity-40"
            >
              <ChevronLeft size={14} aria-hidden="true" />
            </button>
            <span
              data-testid="pdf-page-indicator"
              className="min-w-16 text-center font-medium text-ink"
            >
              {pageNumber} / {numPages}
            </span>
            <button
              type="button"
              aria-label="Halaman berikutnya"
              title="Halaman berikutnya"
              disabled={pageNumber >= numPages}
              onClick={() => setPageNumber((p) => Math.min(numPages, p + 1))}
              className="inline-flex h-7 w-7 items-center justify-center rounded border border-hairline bg-pure-white text-ink hover:bg-paper disabled:opacity-40"
            >
              <ChevronRight size={14} aria-hidden="true" />
            </button>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Perkecil zoom"
              title="Perkecil"
              disabled={scale <= 0.6}
              onClick={() =>
                setScale((s) =>
                  Math.max(0.6, Math.round((s - 0.15) * 100) / 100),
                )
              }
              className="inline-flex h-7 w-7 items-center justify-center rounded border border-hairline bg-pure-white text-ink hover:bg-paper disabled:opacity-40"
            >
              <ZoomOut size={14} aria-hidden="true" />
            </button>
            <span className="min-w-11 text-center font-medium text-ink">
              {Math.round(scale * 100)}%
            </span>
            <button
              type="button"
              aria-label="Perbesar zoom"
              title="Perbesar"
              disabled={scale >= 2.2}
              onClick={() =>
                setScale((s) =>
                  Math.min(2.2, Math.round((s + 0.15) * 100) / 100),
                )
              }
              className="inline-flex h-7 w-7 items-center justify-center rounded border border-hairline bg-pure-white text-ink hover:bg-paper disabled:opacity-40"
            >
              <ZoomIn size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
