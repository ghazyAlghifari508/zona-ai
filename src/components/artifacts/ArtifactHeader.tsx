import {
  Cancel01Icon,
  CheckmarkCircle02Icon,
  Copy01Icon,
  Download01Icon,
} from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { Code2, Maximize2, Minimize2, PanelsTopLeft } from 'lucide-react'
import { type ChangeEvent, useState } from 'react'
import {
  findCatalogEntry,
  useModelCatalog,
} from '@/components/chat/useModelCatalog'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import {
  type ArtifactSummary,
  type ArtifactVersionDescriptor,
  isDesignCanvasKind,
  isNativeDocumentKind,
} from '@/lib/artifacts/contracts'
import {
  buildDesignDownloadFileName,
  sanitizeDesignFileStem,
} from '@/lib/design/contracts'

export type ArtifactHeaderProps = {
  designMode?: 'canvas' | 'code'
  onDesignModeChange?: (mode: 'canvas' | 'code') => void
  designDirty?: boolean
  summary: ArtifactSummary
  versions: ArtifactVersionDescriptor[]
  activeVersionId: string
  source: string | undefined
  onVersionChange: (input: { artifactId: string; versionId: string }) => void
  onCloseTab?: (artifactId: string) => void
  onClosePanel?: () => void
  expanded?: boolean
  onToggleExpanded?: () => void
  onCopy: (source: string) => void
  onAddMention?: (input: {
    artifactId: string
    versionId: string
    mode: 'context' | 'revise'
  }) => void
}

export function ArtifactHeader({
  summary,
  designMode,
  onDesignModeChange,
  designDirty,
  versions,
  activeVersionId,
  source,
  onVersionChange,
  onCopy,
  onClosePanel,
  expanded = false,
  onToggleExpanded,
}: ArtifactHeaderProps) {
  const catalog = useModelCatalog()
  const [copied, setCopied] = useState(false)

  const displayName =
    findCatalogEntry(catalog, summary.modelId)?.displayName ?? 'Model AI'
  const isBinaryDocument = isNativeDocumentKind(summary.kind)
  const isDesignCanvas = isDesignCanvasKind(summary.kind)
  const selected =
    versions.find((version) => version.versionId === activeVersionId) ?? null
  const designMeta = selected?.designMeta ?? summary.designMeta
  const formatLabel = isBinaryDocument
    ? summary.kind.toUpperCase()
    : isDesignCanvas
      ? designMeta
        ? `Design · ${designMeta.frameCount} ${designMeta.frameCount === 1 ? 'frame' : 'frames'}`
        : 'Design'
      : null
  const download = selected
    ? {
        href: isDesignCanvas
          ? `/api/artifacts/${summary.artifactId}/versions/${selected.versionId}?download=1`
          : `/api/attachments/${selected.attachmentId}?download=1`,
        fileName: isDesignCanvas
          ? designMeta
            ? buildDesignDownloadFileName(selected.title, designMeta.frameCount)
            : sanitizeDesignFileStem(selected.title, 'design')
          : selected.fileName,
        version: selected.version,
      }
    : activeVersionId === summary.currentVersionId
      ? {
          href: isDesignCanvas
            ? `/api/artifacts/${summary.artifactId}/versions/${activeVersionId}?download=1`
            : `/api/attachments/${summary.attachmentId}?download=1`,
          fileName: isDesignCanvas
            ? designMeta
              ? buildDesignDownloadFileName(
                  summary.title,
                  designMeta.frameCount,
                )
              : sanitizeDesignFileStem(summary.title, 'design')
            : summary.fileName,
          version: summary.currentVersion,
        }
      : null

  const handleVersionChange = (event: ChangeEvent<HTMLSelectElement>) => {
    if (!event.target.value) return
    onVersionChange({
      artifactId: summary.artifactId,
      versionId: event.target.value,
    })
  }

  const handleCopy = () => {
    if (source === undefined) return
    onCopy(source)
    try {
      void navigator.clipboard?.writeText(source).catch(() => {})
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard is best-effort; callback received exact bytes
    }
  }

  return (
    <div
      data-testid="artifact-header"
      className="flex shrink-0 items-center justify-between gap-3 border-b border-hairline bg-pure-white px-3 py-2"
    >
      <div className="min-w-0 flex-1">
        <h2
          data-testid="artifact-header-title"
          className="truncate text-[13px] font-semibold leading-tight text-ink"
        >
          {summary.title}
        </h2>
        <p
          data-testid="artifact-header-model"
          className="truncate text-[11px] leading-tight text-stone"
        >
          {formatLabel ? `${formatLabel} · ${displayName}` : displayName}
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        {isDesignCanvas && onDesignModeChange && (
          <fieldset
            aria-label="Design view"
            className="flex shrink-0 items-center rounded-md border border-hairline bg-paper p-0.5"
          >
            {(
              [
                ['canvas', PanelsTopLeft],
                ['code', Code2],
              ] as const
            ).map(([mode, Icon]) => (
              <button
                key={mode}
                type="button"
                aria-label={mode === 'canvas' ? 'Canvas' : 'Code'}
                title={mode === 'canvas' ? 'Canvas' : 'Code'}
                aria-pressed={mode === designMode}
                onClick={() => onDesignModeChange(mode)}
                className={`inline-flex h-6 w-7 items-center justify-center rounded text-stone focus-visible:outline-2 focus-visible:outline-notion-blue ${mode === designMode ? 'bg-pure-white text-ink' : 'hover:bg-ink/5'}`}
              >
                <Icon size={14} aria-hidden="true" />
              </button>
            ))}
          </fieldset>
        )}
        <label
          htmlFor={`artifact-version-${summary.artifactId}`}
          className="sr-only"
        >
          {`Version for ${summary.title}`}
        </label>
        <NativeSelect
          id={`artifact-version-${summary.artifactId}`}
          aria-label={`Version for ${summary.title}`}
          data-testid="artifact-version-select"
          size="sm"
          className="bg-pure-white"
          value={activeVersionId}
          onChange={handleVersionChange}
          disabled={versions.length === 0 || designDirty}
        >
          {versions.length === 0 ? (
            <NativeSelectOption value={activeVersionId}>
              {`v${summary.currentVersion}`}
            </NativeSelectOption>
          ) : (
            versions.map((version) => (
              <NativeSelectOption
                key={version.versionId}
                value={version.versionId}
              >
                {`v${version.version}`}
              </NativeSelectOption>
            ))
          )}
        </NativeSelect>

        {!isBinaryDocument && !isDesignCanvas && (
          <button
            type="button"
            aria-label={`Copy ${summary.title}`}
            title={copied ? 'Disalin!' : 'Salin isi file'}
            data-testid="artifact-copy"
            disabled={source === undefined}
            onClick={handleCopy}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded border border-hairline bg-pure-white text-stone transition-colors duration-150 hover:border-hairline-strong hover:bg-ink/5 hover:text-ink disabled:opacity-40"
          >
            <HugeiconsIcon
              icon={copied ? CheckmarkCircle02Icon : Copy01Icon}
              size={14}
              strokeWidth={1.75}
              className={copied ? 'text-green-600' : ''}
              aria-hidden="true"
            />
          </button>
        )}

        {download && !designDirty ? (
          <a
            href={download.href}
            download={download.fileName}
            aria-label={`Download ${summary.title} version ${download.version}`}
            title={`Unduh ${download.fileName}`}
            data-testid="artifact-download"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded border border-hairline bg-pure-white text-stone transition-colors duration-150 hover:border-hairline-strong hover:bg-ink/5 hover:text-ink"
          >
            <HugeiconsIcon
              icon={Download01Icon}
              size={14}
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </a>
        ) : (
          <button
            type="button"
            aria-label={`Download ${summary.title} unavailable`}
            title={
              designDirty
                ? 'Simpan atau batalkan draft dahulu'
                : 'Unduh tidak tersedia'
            }
            data-testid="artifact-download"
            disabled
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded border border-hairline bg-pure-white text-stone opacity-40"
          >
            <HugeiconsIcon
              icon={Download01Icon}
              size={14}
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </button>
        )}
        {onToggleExpanded && (
          <button
            type="button"
            aria-label={
              expanded ? 'Restore artifact panel' : 'Expand artifact panel'
            }
            title={expanded ? 'Kembalikan ukuran panel' : 'Perluas panel'}
            aria-pressed={expanded}
            onClick={onToggleExpanded}
            className="hidden h-7 w-7 shrink-0 items-center justify-center rounded text-stone hover:bg-ink/5 hover:text-ink focus-visible:outline-2 focus-visible:outline-notion-blue xl:inline-flex"
          >
            {expanded ? (
              <Minimize2 size={14} aria-hidden="true" />
            ) : (
              <Maximize2 size={14} aria-hidden="true" />
            )}
          </button>
        )}
        {onClosePanel && (
          <button
            type="button"
            aria-label="Close artifact panel"
            title="Tutup panel artifact"
            onClick={onClosePanel}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-stone hover:bg-ink/5 hover:text-ink focus-visible:outline-2 focus-visible:outline-notion-blue"
          >
            <HugeiconsIcon icon={Cancel01Icon} size={14} aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  )
}
