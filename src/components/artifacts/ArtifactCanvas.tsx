import {
  lazy,
  Suspense,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { MarkdownContent } from '@/components/chat/MarkdownContent'
import {
  getArtifactChecklistProgress,
  getStoredArtifactChecklist,
  setStoredArtifactChecklist,
} from '@/lib/artifacts/checklist-toggle'
import {
  type ArtifactDetail,
  type ArtifactSummary,
  isDesignCanvasKind,
  isNativeDocumentKind,
} from '@/lib/artifacts/contracts'
import {
  type ArtifactWorkspaceState,
  artifactVersionKey,
} from '@/lib/artifacts/workspace-state'
import type {
  DesignCanvasLayoutPatch,
  SaveDesignSourceInput,
} from '@/lib/design/contracts'
import { ArtifactHeader } from './ArtifactHeader'
import { ArtifactTabs } from './ArtifactTabs'
import type {
  DesignFrameContext,
  DesignMode,
} from './design/DesignCanvasPreview'
import { useArtifactContent } from './useArtifactContent'

const PdfPreview = lazy(() => import('./PdfPreview'))
const DocxPreview = lazy(() => import('./DocxPreview'))
const XlsxPreview = lazy(() => import('./XlsxPreview'))
const DesignCanvasPreview = lazy(() => import('./design/DesignCanvasPreview'))

export type ArtifactCanvasProps = {
  summaries: ArtifactSummary[]
  detailsByArtifactId: Record<string, ArtifactDetail>
  detailSettledByArtifactId?: Record<string, boolean>
  workspace: ArtifactWorkspaceState
  onSelectTab: (artifactId: string) => void
  onVersionChange: (input: { artifactId: string; versionId: string }) => void
  onCloseTab: (artifactId: string) => void
  onClosePanel: () => void
  expanded?: boolean
  onToggleExpanded?: () => void
  onBackToChat: () => void
  onCopy: (source: string) => void
  onRememberScroll: (input: {
    artifactId: string
    versionId: string
    scrollTop: number
  }) => void
  onAddMention?: (input: {
    artifactId: string
    versionId: string
    mode: 'context' | 'revise'
  }) => void
  onPersistDesignLayout?: (input: {
    artifactId: string
    patch: DesignCanvasLayoutPatch
  }) => Promise<void> | void
  onSelectedDesignFrameChange?: (frameId: string | null) => void
  onDesignContextChange?: (context: DesignFrameContext | null) => void
  onDesignDirtyChange?: (dirty: boolean) => void
  onSaveDesignSource?: (input: SaveDesignSourceInput) => Promise<void>
  designBusy?: boolean
  processingFrameIds?: readonly string[]
}

export function ArtifactCanvas({
  summaries,
  detailsByArtifactId,
  detailSettledByArtifactId,
  workspace,
  onSelectTab,
  onVersionChange,
  onCloseTab,
  onClosePanel,
  expanded,
  onToggleExpanded,
  onBackToChat,
  onCopy,
  onRememberScroll,
  onAddMention,
  onPersistDesignLayout,
  onSelectedDesignFrameChange,
  onDesignContextChange,
  onDesignDirtyChange,
  onSaveDesignSource,
  designBusy,
  processingFrameIds,
}: ArtifactCanvasProps) {
  const openSummaries = workspace.openArtifactIds.flatMap((artifactId) => {
    const summary = summaries.find((entry) => entry.artifactId === artifactId)
    return summary ? [summary] : []
  })
  const activeSummary =
    openSummaries.find(
      (entry) => entry.artifactId === workspace.activeArtifactId,
    ) ?? null

  if (!workspace.isArtifactPanelOpen || !activeSummary) {
    return (
      <section
        aria-label="Artifact canvas"
        data-testid="artifact-canvas"
        className="flex h-full min-h-0 flex-col bg-paper"
      >
        <p data-testid="artifact-canvas-empty" className="p-4 text-[14px]">
          No artifact selected.
        </p>
      </section>
    )
  }

  return (
    <ActiveArtifactCanvas
      key={activeSummary.artifactId}
      openSummaries={openSummaries}
      activeSummary={activeSummary}
      detail={detailsByArtifactId[activeSummary.artifactId]}
      layoutStateReady={
        detailSettledByArtifactId
          ? detailSettledByArtifactId[activeSummary.artifactId] !== false
          : true
      }
      workspace={workspace}
      onSelectTab={onSelectTab}
      onVersionChange={onVersionChange}
      onCloseTab={onCloseTab}
      onClosePanel={onClosePanel}
      expanded={expanded}
      onToggleExpanded={onToggleExpanded}
      onBackToChat={onBackToChat}
      onCopy={onCopy}
      onRememberScroll={onRememberScroll}
      onAddMention={onAddMention}
      onPersistDesignLayout={onPersistDesignLayout}
      onSelectedDesignFrameChange={onSelectedDesignFrameChange}
      onDesignContextChange={onDesignContextChange}
      onDesignDirtyChange={onDesignDirtyChange}
      onSaveDesignSource={onSaveDesignSource}
      designBusy={designBusy}
      processingFrameIds={processingFrameIds}
    />
  )
}

function ActiveArtifactCanvas({
  openSummaries,
  activeSummary,
  detail,
  layoutStateReady,
  workspace,
  onSelectTab,
  onVersionChange,
  onCloseTab,
  onClosePanel,
  expanded,
  onToggleExpanded,
  onBackToChat,
  onCopy,
  onRememberScroll,
  onAddMention,
  onPersistDesignLayout,
  onSelectedDesignFrameChange,
  onDesignContextChange,
  onDesignDirtyChange,
  onSaveDesignSource,
  designBusy,
  processingFrameIds,
}: {
  openSummaries: ArtifactSummary[]
  activeSummary: ArtifactSummary
  detail: ArtifactDetail | undefined
  layoutStateReady: boolean
  workspace: ArtifactWorkspaceState
  onSelectTab: (artifactId: string) => void
  onVersionChange: (input: { artifactId: string; versionId: string }) => void
  onCloseTab: (artifactId: string) => void
  onClosePanel: () => void
  expanded?: boolean
  onToggleExpanded?: () => void
  onBackToChat: () => void
  onCopy: (source: string) => void
  onRememberScroll: (input: {
    artifactId: string
    versionId: string
    scrollTop: number
  }) => void
  onAddMention?: (input: {
    artifactId: string
    versionId: string
    mode: 'context' | 'revise'
  }) => void
  onPersistDesignLayout?: (input: {
    artifactId: string
    patch: DesignCanvasLayoutPatch
  }) => Promise<void> | void
  onSelectedDesignFrameChange?: (frameId: string | null) => void
  onDesignContextChange?: (context: DesignFrameContext | null) => void
  onDesignDirtyChange?: (dirty: boolean) => void
  onSaveDesignSource?: (input: SaveDesignSourceInput) => Promise<void>
  designBusy?: boolean
  processingFrameIds?: readonly string[]
}) {
  const [designMode, setDesignMode] = useState<DesignMode>('canvas')
  const [designDirty, setDesignDirty] = useState(false)
  const reportDirty = (dirty: boolean) => {
    setDesignDirty(dirty)
    onDesignDirtyChange?.(dirty)
  }
  const versions = detail?.versions ?? []
  const activeVersionId =
    workspace.activeVersionByArtifactId[activeSummary.artifactId] ??
    activeSummary.currentVersionId
  const selectedVersion =
    versions.find((v) => v.versionId === activeVersionId) ?? null
  const isNativeDocument = isNativeDocumentKind(activeSummary.kind)
  const isDesignCanvas = isDesignCanvasKind(activeSummary.kind)
  const activeAttachmentId =
    selectedVersion?.attachmentId ?? activeSummary.attachmentId
  const activeFileName = selectedVersion?.fileName ?? activeSummary.fileName
  const content = useArtifactContent({
    artifactId: activeSummary.artifactId,
    versionId: activeVersionId,
    enabled: !isNativeDocument && !isDesignCanvas && activeVersionId.length > 0,
  })
  const previewRef = useRef<HTMLDivElement>(null)
  const versionKey = artifactVersionKey(
    activeSummary.artifactId,
    activeVersionId,
  )
  const [checklistState, setChecklistState] = useState<Record<string, boolean>>(
    () => getStoredArtifactChecklist(activeSummary.artifactId, activeVersionId),
  )

  useEffect(() => {
    setChecklistState(
      getStoredArtifactChecklist(activeSummary.artifactId, activeVersionId),
    )
  }, [activeSummary.artifactId, activeVersionId])

  const activeSource = content.source ?? ''
  const previewSource =
    activeSummary.kind === 'agent-skill'
      ? activeSource.replace(
          /^\uFEFF?---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/,
          '',
        )
      : activeSource
  const checklistProgress =
    activeSummary.kind === 'checklist'
      ? getArtifactChecklistProgress(activeSource, checklistState)
      : null

  const handleToggleTask = (itemId: string, nextChecked: boolean) => {
    setChecklistState((prev) => {
      const next = { ...prev, [itemId]: nextChecked }
      setStoredArtifactChecklist(
        activeSummary.artifactId,
        activeVersionId,
        next,
      )
      return next
    })
  }

  const savedScrollTop = workspace.scrollTopByVersionKey[versionKey] ?? 0
  const recordedVersionKeyRef = useRef<string | null>(null)
  const rememberOnCleanup = useEffectEvent(
    (artifactId: string, versionId: string, key: string) => {
      if (recordedVersionKeyRef.current === key) return
      onRememberScroll({
        artifactId,
        versionId,
        scrollTop: previewRef.current?.scrollTop ?? 0,
      })
    },
  )

  useLayoutEffect(() => {
    recordedVersionKeyRef.current = null
    if (previewRef.current) previewRef.current.scrollTop = savedScrollTop
    return () => {
      rememberOnCleanup(activeSummary.artifactId, activeVersionId, versionKey)
    }
  }, [activeSummary.artifactId, activeVersionId, savedScrollTop, versionKey])

  const rememberCurrentScroll = () => {
    recordedVersionKeyRef.current = versionKey
    onRememberScroll({
      artifactId: activeSummary.artifactId,
      versionId: activeVersionId,
      scrollTop: previewRef.current?.scrollTop ?? 0,
    })
  }
  const handleSelectTab = (artifactId: string) => {
    if (artifactId === activeSummary.artifactId || designDirty) return
    rememberCurrentScroll()
    onSelectTab(artifactId)
  }
  const handleVersionChange = (input: {
    artifactId: string
    versionId: string
  }) => {
    if (input.versionId === activeVersionId || designDirty) return
    rememberCurrentScroll()
    onVersionChange(input)
  }
  const handleCloseTab = (artifactId: string) => {
    if (designDirty) return
    if (artifactId === activeSummary.artifactId) rememberCurrentScroll()
    onCloseTab(artifactId)
  }

  return (
    <section
      aria-label="Artifact canvas"
      data-testid="artifact-canvas"
      className="flex h-full min-h-0 flex-col bg-paper"
    >
      <div className="shrink-0 border-b border-hairline bg-pure-white">
        <div className="flex min-h-12 shrink-0 items-center gap-2 pl-14 pr-2 py-1 xl:px-2">
          <button
            type="button"
            aria-label="Back to chat"
            data-testid="artifact-back-to-chat"
            onClick={() => {
              if (!designDirty) onBackToChat()
            }}
            className="inline-flex h-8 shrink-0 items-center rounded-md px-2 text-[13px] font-medium text-stone hover:text-ink xl:hidden"
          >
            Back
          </button>
          <ArtifactTabs
            summaries={openSummaries}
            activeArtifactId={activeSummary.artifactId}
            onSelectTab={handleSelectTab}
            onCloseTab={handleCloseTab}
          />
        </div>
        <ArtifactHeader
          summary={activeSummary}
          versions={versions}
          activeVersionId={activeVersionId}
          source={activeSource}
          onVersionChange={handleVersionChange}
          onCloseTab={handleCloseTab}
          onClosePanel={() => {
            if (!designDirty) onClosePanel()
          }}
          designMode={designMode}
          onDesignModeChange={setDesignMode}
          designDirty={designDirty}
          expanded={expanded}
          onToggleExpanded={onToggleExpanded}
          onCopy={onCopy}
          onAddMention={onAddMention}
        />
      </div>

      {isDesignCanvas ? (
        <div
          data-testid="artifact-preview"
          className="flex min-h-0 flex-1 flex-col overflow-hidden bg-paper"
        >
          <Suspense
            fallback={
              <p
                role="status"
                data-testid="artifact-preview-loading"
                className="p-4 text-[13px] text-stone"
              >
                Memuat Design Canvas…
              </p>
            }
          >
            <DesignCanvasPreview
              artifactId={activeSummary.artifactId}
              versionId={activeVersionId}
              currentVersionId={activeSummary.currentVersionId}
              mode={designMode}
              onContextChange={onDesignContextChange}
              onDirtyChange={reportDirty}
              onSave={onSaveDesignSource}
              busy={designBusy}
              processingFrameIds={processingFrameIds}
              layoutState={detail?.layoutState}
              layoutStateReady={layoutStateReady}
              onPersistLayout={
                onPersistDesignLayout
                  ? (patch) =>
                      onPersistDesignLayout({
                        artifactId: activeSummary.artifactId,
                        patch,
                      })
                  : undefined
              }
              onSelectedFrameChange={onSelectedDesignFrameChange}
            />
          </Suspense>
        </div>
      ) : isNativeDocument ? (
        <div
          data-testid="artifact-preview"
          className="flex min-h-0 flex-1 flex-col overflow-hidden bg-pure-white"
        >
          <Suspense
            fallback={
              <p
                role="status"
                data-testid="artifact-preview-loading"
                className="p-4 text-[13px] text-stone"
              >
                Memuat pratinjau dokumen…
              </p>
            }
          >
            {activeSummary.kind === 'pdf' ? (
              <PdfPreview
                artifactId={activeSummary.artifactId}
                versionId={activeVersionId}
                attachmentId={activeAttachmentId}
                fileName={activeFileName}
              />
            ) : activeSummary.kind === 'docx' ? (
              <DocxPreview
                artifactId={activeSummary.artifactId}
                versionId={activeVersionId}
                attachmentId={activeAttachmentId}
                fileName={activeFileName}
              />
            ) : (
              <XlsxPreview
                artifactId={activeSummary.artifactId}
                versionId={activeVersionId}
                attachmentId={activeAttachmentId}
                fileName={activeFileName}
              />
            )}
          </Suspense>
        </div>
      ) : (
        <div
          ref={previewRef}
          data-testid="artifact-preview"
          className="zona-scroll min-h-0 flex-1 overflow-auto bg-pure-white p-4"
        >
          {content.isPending ? (
            <p role="status" data-testid="artifact-preview-loading">
              Loading artifact preview…
            </p>
          ) : content.error ? (
            <div role="alert" data-testid="artifact-preview-error">
              <p>{content.error}</p>
              <button
                type="button"
                aria-label={`Retry loading ${activeSummary.title}`}
                data-testid="artifact-preview-retry"
                onClick={() => content.refetch()}
                className="mt-2 inline-flex h-8 items-center rounded-md border border-hairline bg-pure-white px-3 text-[13px] font-medium text-ink"
              >
                Retry
              </button>
            </div>
          ) : (
            <>
              {checklistProgress && checklistProgress.total > 0 && (
                <div className="mb-4 flex items-center gap-3 text-[12px] text-stone">
                  <progress
                    aria-label="Checklist progress"
                    value={checklistProgress.completed}
                    max={checklistProgress.total}
                    className="h-1.5 min-w-0 flex-1 accent-notion-blue"
                  />
                  <span aria-live="polite">
                    {checklistProgress.completed}/{checklistProgress.total}{' '}
                    selesai
                  </span>
                </div>
              )}
              <MarkdownContent
                text={previewSource}
                taskOverrides={checklistState}
                onToggleTask={handleToggleTask}
              />
            </>
          )}
        </div>
      )}
    </section>
  )
}
