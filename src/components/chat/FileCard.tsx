import { Download01Icon, File01Icon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { FileSpreadsheet, FileText } from 'lucide-react'
import type { KeyboardEvent, MouseEvent } from 'react'
import {
  type ArtifactDescriptor,
  DOCX_MIME_TYPE,
  PDF_MIME_TYPE,
  XLSX_MIME_TYPE,
} from '@/lib/artifacts/contracts'
import type { ArtifactKind } from '@/lib/chat/skills'

type LegacyArtifactDescriptor = {
  kind: ArtifactKind
  attachmentId: string
  fileName: string
  fileSize: number
  mimeType: string
}

export type FileCardProps = {
  artifact: ArtifactDescriptor | LegacyArtifactDescriptor
  onOpen?: (artifact: ArtifactDescriptor) => void
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const kb = bytes / 1024
  if (kb < 1024) return `${kb.toFixed(1)} KB`
  const mb = kb / 1024
  return `${mb.toFixed(1)} MB`
}

function getFileTypeMeta(
  artifact: ArtifactDescriptor | LegacyArtifactDescriptor,
): {
  label: string
  toneClass: string
  iconKind: 'pdf' | 'docx' | 'xlsx' | 'markdown'
} {
  if (artifact.kind === 'pdf' || artifact.mimeType === PDF_MIME_TYPE) {
    return {
      label: 'PDF',
      toneClass: 'text-coral',
      iconKind: 'pdf',
    }
  }
  if (artifact.kind === 'docx' || artifact.mimeType === DOCX_MIME_TYPE) {
    return {
      label: 'DOCX',
      toneClass: 'text-notion-blue',
      iconKind: 'docx',
    }
  }
  if (artifact.kind === 'xlsx' || artifact.mimeType === XLSX_MIME_TYPE) {
    return {
      label: 'XLSX',
      toneClass: 'text-emerald-700 dark:text-emerald-400',
      iconKind: 'xlsx',
    }
  }
  return {
    label:
      artifact.mimeType === 'text/markdown'
        ? 'Markdown'
        : (artifact.fileName.split('.').pop()?.toUpperCase() ?? 'File'),
    toneClass: 'text-ink',
    iconKind: 'markdown',
  }
}

export function FileCard({ artifact, onOpen }: FileCardProps) {
  const downloadUrl = `/api/attachments/${artifact.attachmentId}?download=1`
  const openableArtifact = 'artifactId' in artifact ? artifact : null
  const fileMeta = getFileTypeMeta(artifact)

  const openArtifact = () => {
    if (openableArtifact) onOpen?.(openableArtifact)
  }
  const handleOpenKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    openArtifact()
  }
  const stopDownloadPropagation = (event: MouseEvent<HTMLAnchorElement>) => {
    event.stopPropagation()
  }

  const icon =
    fileMeta.iconKind === 'xlsx' ? (
      <FileSpreadsheet size={18} strokeWidth={1.75} aria-hidden="true" />
    ) : fileMeta.iconKind === 'pdf' || fileMeta.iconKind === 'docx' ? (
      <FileText size={18} strokeWidth={1.75} aria-hidden="true" />
    ) : (
      <HugeiconsIcon
        icon={File01Icon}
        size={18}
        strokeWidth={1.75}
        aria-hidden="true"
      />
    )

  const content = (
    <>
      <div
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-hairline bg-paper ${fileMeta.toneClass}`}
      >
        {icon}
      </div>

      <div className="min-w-0 text-left">
        <p
          data-testid="artifact-file-name"
          className="truncate text-[13.5px] font-semibold leading-tight text-ink"
          title={artifact.fileName}
        >
          {artifact.fileName}
        </p>
        <div className="mt-0.5 flex items-center gap-1.5 text-[12px] text-stone">
          <span className="font-medium uppercase tracking-[0.02em]">
            {fileMeta.label}
          </span>
          {artifact.fileSize > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span data-testid="artifact-file-size">
                {formatFileSize(artifact.fileSize)}
              </span>
            </>
          )}
        </div>
      </div>
    </>
  )

  return (
    <div
      data-testid="artifact-file-card"
      data-file-format={fileMeta.iconKind}
      className="my-2.5 flex w-full max-w-md items-center justify-between gap-2 rounded-xl border border-hairline bg-pure-white px-2 py-1.5 transition-colors duration-200 hover:border-hairline-strong"
    >
      {openableArtifact && onOpen ? (
        <button
          type="button"
          onClick={openArtifact}
          onKeyDown={handleOpenKeyDown}
          aria-label={`Buka ${artifact.fileName}`}
          className="flex min-h-10 min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-lg px-1.5 py-1 text-left transition-colors duration-150 hover:bg-paper focus-visible:outline-2 focus-visible:outline-notion-blue"
        >
          {content}
        </button>
      ) : (
        <div className="flex min-h-10 min-w-0 flex-1 items-center gap-2.5 px-1.5 py-1">
          {content}
        </div>
      )}

      <a
        href={downloadUrl}
        download={artifact.fileName}
        aria-label={`Download ${artifact.fileName}`}
        title={`Unduh ${artifact.fileName}`}
        data-testid="artifact-download-btn"
        onClick={stopDownloadPropagation}
        className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-hairline bg-pure-white text-stone transition-colors duration-150 hover:border-hairline-strong hover:bg-paper hover:text-ink focus-visible:outline-2 focus-visible:outline-notion-blue"
      >
        <HugeiconsIcon
          icon={Download01Icon}
          size={16}
          strokeWidth={1.75}
          aria-hidden="true"
        />
      </a>
    </div>
  )
}
