import { ArrowUpRight, PanelsTopLeft } from 'lucide-react'
import type { KeyboardEvent } from 'react'
import type { ArtifactDescriptor } from '@/lib/artifacts/contracts'
import type { ArtifactKind } from '@/lib/chat/skills'
import type { DesignMeta } from '@/lib/design/contracts'

type MinimalDesignArtifact = {
  kind: ArtifactKind
  attachmentId: string
  fileName: string
  fileSize: number
  mimeType: string
  title?: string
  designMeta?: DesignMeta
}

export type DesignArtifactCardProps = {
  artifact: ArtifactDescriptor | MinimalDesignArtifact
  onOpen?: (artifact: ArtifactDescriptor) => void
}

export function DesignArtifactCard({
  artifact,
  onOpen,
}: DesignArtifactCardProps) {
  const openable = 'artifactId' in artifact ? artifact : null
  const title =
    artifact.title?.trim() ||
    artifact.fileName.replace(/\.design\.json$/i, '') ||
    'Design Canvas'
  const frameCount = artifact.designMeta?.frameCount
  const subtitle =
    typeof frameCount === 'number' && frameCount > 0
      ? `${frameCount} ${frameCount === 1 ? 'frame' : 'frames'}`
      : 'Design Canvas'

  const handleOpen = () => {
    if (openable) onOpen?.(openable)
  }
  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    handleOpen()
  }

  const inner = (
    <>
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-hairline bg-paper text-notion-blue">
        <PanelsTopLeft size={17} strokeWidth={1.75} aria-hidden="true" />
      </div>
      <div className="min-w-0 flex-1 text-left">
        <p
          data-testid="design-artifact-title"
          className="truncate text-[13.5px] font-semibold leading-tight text-ink"
          title={title}
        >
          {title}
        </p>
        <p
          data-testid="design-artifact-frame-count"
          className="mt-0.5 text-[12px] text-stone"
        >
          {subtitle}
        </p>
      </div>
      <ArrowUpRight
        size={16}
        strokeWidth={1.75}
        className="shrink-0 text-stone transition-colors group-hover:text-ink"
        aria-hidden="true"
      />
    </>
  )

  return (
    <div data-testid="design-artifact-card" className="my-2.5 w-full max-w-md">
      {openable && onOpen ? (
        <button
          type="button"
          onClick={handleOpen}
          onKeyDown={handleKeyDown}
          aria-label={`Buka desain ${title}`}
          className="group flex w-full cursor-pointer items-center gap-3 rounded-xl border border-hairline bg-pure-white px-3 py-2.5 transition-colors duration-150 hover:border-hairline-strong hover:bg-ink/[0.02] focus-visible:outline-2 focus-visible:outline-notion-blue"
        >
          {inner}
        </button>
      ) : (
        <div className="flex w-full items-center gap-3 rounded-xl border border-hairline bg-pure-white px-3 py-2.5">
          {inner}
        </div>
      )}
    </div>
  )
}
