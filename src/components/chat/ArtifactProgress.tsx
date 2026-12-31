import { AlertCircleIcon, Loading03Icon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import type { ArtifactPhase } from '@/lib/ai/artifact-stream'
import type { ArtifactKind } from '@/lib/chat/skills'

export type ArtifactProgressProps = {
  kind: ArtifactKind
  phase: ArtifactPhase
  section?: string
  errorMessage?: string
}

export function getArtifactStatusText(
  kind: ArtifactKind,
  phase: ArtifactPhase,
  section?: string,
): string {
  if (kind === 'pdf' || kind === 'docx' || kind === 'xlsx') {
    const label =
      kind === 'pdf' ? 'PDF' : kind === 'docx' ? 'Word (DOCX)' : 'Excel (XLSX)'
    switch (phase) {
      case 'preparing':
        return `Menyiapkan ${label}...`
      case 'generating':
        return `Membuat file ${label}...`
      case 'validating':
        return `Memvalidasi file ${label}...`
      case 'saving':
        return `Menyimpan file ${label}...`
      case 'completed':
        return `File ${label} selesai dibuat.`
      case 'failed':
        return `Pembuatan file ${label} gagal.`
      case 'cancelled':
        return `Pembuatan file ${label} dibatalkan.`
    }
  }
  if (kind === 'agent-skill') {
    switch (phase) {
      case 'preparing':
        return 'Menyiapkan skill...'
      case 'generating':
        return 'Menulis instruksi...'
      case 'validating':
        return 'Memvalidasi format...'
      case 'saving':
        return 'Menyiapkan file Markdown...'
      case 'completed':
        return 'Skill selesai dibuat.'
      case 'failed':
        return 'Pembuatan skill gagal.'
      case 'cancelled':
        return 'Pembuatan skill dibatalkan.'
    }
  }
  if (kind === 'design-canvas') {
    switch (phase) {
      case 'preparing':
        return 'Menyiapkan Design Canvas...'
      case 'generating':
        return section
          ? `Menyusun frame ${section}...`
          : 'Merancang desain UI...'
      case 'validating':
        return 'Memvalidasi desain & keamanan HTML...'
      case 'saving':
        return 'Menyimpan Design Canvas...'
      case 'completed':
        return 'Design Canvas selesai dibuat.'
      case 'failed':
        return 'Pembuatan Design Canvas gagal.'
      case 'cancelled':
        return 'Pembuatan Design Canvas dibatalkan.'
    }
  }
  if (kind === 'checklist') {
    switch (phase) {
      case 'preparing':
        return 'Menyiapkan checklist...'
      case 'generating':
        return 'Menyusun checklist...'
      case 'validating':
        return 'Memvalidasi checklist...'
      case 'saving':
        return 'Menyiapkan file checklist...'
      case 'completed':
        return 'Checklist selesai dibuat.'
      case 'failed':
        return 'Pembuatan checklist gagal.'
      case 'cancelled':
        return 'Pembuatan checklist dibatalkan.'
    }
  }
  switch (phase) {
    case 'preparing':
      return 'Menyiapkan Plan...'
    case 'generating':
      return section ? `Menyusun ${section}...` : 'Menyusun Plan...'
    case 'validating':
      return 'Memvalidasi dokumen...'
    case 'saving':
      return 'Menyiapkan file Markdown...'
    case 'completed':
      return 'Plan selesai dibuat.'
    case 'failed':
      return 'Pembuatan Plan gagal.'
    case 'cancelled':
      return 'Pembuatan Plan dibatalkan.'
  }
}

export function ArtifactProgress({
  kind,
  phase,
  section,
  errorMessage,
}: ArtifactProgressProps) {
  if (phase === 'completed') return null
  const isError = phase === 'failed'
  const statusText =
    isError && errorMessage
      ? errorMessage
      : getArtifactStatusText(kind, phase, section)

  return (
    <div className="my-2 min-w-0 space-y-2">
      <div
        data-testid="artifact-progress"
        data-phase={phase}
        data-section={section ?? ''}
        data-kind={kind}
        className="inline-flex max-w-full items-center gap-3 rounded-xl border border-hairline bg-pure-white px-4 py-3"
      >
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-paper">
          {isError ? (
            <HugeiconsIcon
              icon={AlertCircleIcon}
              size={16}
              strokeWidth={2}
              className="text-coral"
              aria-hidden="true"
            />
          ) : phase === 'cancelled' ? (
            <HugeiconsIcon
              icon={AlertCircleIcon}
              size={16}
              strokeWidth={2}
              aria-hidden="true"
            />
          ) : (
            <HugeiconsIcon
              icon={Loading03Icon}
              size={16}
              strokeWidth={2}
              className="animate-spin text-ink/70"
              aria-hidden="true"
            />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p
              data-testid="artifact-progress-text"
              className={`text-[14px] font-medium leading-tight ${isError ? 'text-coral' : 'text-ink'}`}
            >
              {statusText}
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
