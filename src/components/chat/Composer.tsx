import {
  ArrowUp02Icon,
  Attachment01Icon,
  GlobalSearchIcon,
  Loading03Icon,
  StopIcon,
} from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { PanelsTopLeft, X } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { ArtifactMentionChips } from '@/components/artifacts/ArtifactMentionChips'
import { ArtifactMentionPicker } from '@/components/artifacts/ArtifactMentionPicker'
import type { DesignFrameContext } from '@/components/artifacts/design/DesignCanvasPreview'
import type { ArtifactSummary } from '@/lib/artifacts/contracts'
import {
  type ArtifactMentionCandidate,
  type ArtifactMentionDraft,
  type ArtifactMentionDraftState,
  type ArtifactMentionInput,
  addArtifactMention,
  filterArtifactMentions,
  findActiveMentionQuery,
  removeArtifactMention,
  replaceActiveMentionQuery,
  setArtifactMentionMode,
} from '@/lib/artifacts/mentions'
import { canSendCompareWith } from '@/lib/chat/compare-selection'
import {
  beginPromptHistoryNavigation,
  type PromptHistoryNavigation,
  type PromptHistoryTransition,
  stepPromptHistoryNavigation,
} from '@/lib/chat/prompt-history'
import { resolveEnabledSkillId } from '@/lib/chat/skill-availability'
import {
  consumeSkillResetNotice,
  getDefaultSkillPreference,
} from '@/lib/chat/skill-preference'
import { skillSupportsCompare } from '@/lib/chat/skills'
import { getDefaultModelPreference } from '@/lib/models/preference'
import type { PlanId } from '@/lib/pricing/plans'
import { AttachmentPreview, type PreviewAttachment } from './AttachmentPreview'
import { ModelSelector } from './ModelSelector'
import { SKILLS, SkillSelector } from './SkillSelector'
import { findCatalogEntry, useModelCatalog } from './useModelCatalog'

type Props = {
  designContext?: DesignFrameContext | null
  onRemoveDesignContext?: () => void
  designDraftPending?: boolean
  onSend: (
    content: string,
    modelId: string,
    skillId: string,
    attachmentIds?: string[],
    enableWebSearch?: boolean,
    artifactMentions?: ArtifactMentionInput[],
  ) => void
  onSendCompare?: (
    content: string,
    modelIds: string[],
    skillId: string,
    attachmentIds?: string[],
    enableWebSearch?: boolean,
    artifactMentions?: ArtifactMentionInput[],
  ) => void
  onStop?: () => void
  isStreaming?: boolean
  disabled?: boolean
  credits?: number
  planId?: PlanId
  initialModel?: string
  compareModelIds?: string[]
  onCompareModelIdsChange?: (ids: string[]) => void
  compareEnabled?: boolean
  onCompareEnabledChange?: (enabled: boolean) => void
  conversationId?: string
  guest?: boolean
  onSignIn?: () => void
  value?: string
  onChange?: (val: string) => void
  onDraftChange?: (draft: string) => void
  initialContent?: string
  placement?: 'fixed' | 'inline'
  autoFocusInput?: boolean
  modelValue?: string
  onModelChange?: (id: string) => void
  skillValue?: string
  onSkillChange?: (id: string) => void
  promptHistory?: readonly string[]
  availableArtifacts?: readonly ArtifactSummary[]
  mentionsValue?: ArtifactMentionDraft[]
  onMentionsChange?: (mentions: ArtifactMentionDraft[]) => void
}

const MIN_TEXTAREA_HEIGHT = 56
const MAX_TEXTAREA_HEIGHT = 240

export function Composer({
  designContext,
  onRemoveDesignContext,
  designDraftPending,
  onSend,
  onSendCompare,
  onStop,
  isStreaming = false,
  disabled = false,
  credits = 0,
  planId = 'free',
  initialModel = 'auto',
  compareModelIds = [],
  onCompareModelIdsChange,
  compareEnabled = false,
  onCompareEnabledChange,
  conversationId,
  guest = false,
  onSignIn,
  value,
  onChange,
  onDraftChange,
  initialContent = '',
  placement = 'fixed',
  autoFocusInput = false,
  modelValue,
  onModelChange,
  skillValue,
  onSkillChange,
  promptHistory = [],
  availableArtifacts = [],
  mentionsValue,
  onMentionsChange,
}: Props) {
  const [internalContent, setInternalContent] = useState(() => initialContent)
  const isControlled = value !== undefined
  const content = isControlled ? value : internalContent
  // Last value emitted through updateContent. If a parent round-trips it back
  // through initialContent/value, that is an echo, not an external edit.
  const lastEmittedRef = useRef<string | null>(null)
  // Last externally supplied initialContent this composer actually adopted.
  const appliedInitialContentRef = useRef(initialContent)

  const updateContent = useCallback(
    (val: string) => {
      lastEmittedRef.current = val
      if (!isControlled) {
        setInternalContent(val)
      }
      onChange?.(val)
      onDraftChange?.(val)
    },
    [isControlled, onChange, onDraftChange],
  )
  const [internalModelId, setInternalModelId] = useState(() =>
    initialModel !== 'auto' ? initialModel : getDefaultModelPreference(),
  )
  const [internalSkillId, setInternalSkillId] = useState(() =>
    getDefaultSkillPreference(),
  )
  const [skillResetNotice, setSkillResetNotice] = useState(() =>
    consumeSkillResetNotice(),
  )
  const [internalMentions, setInternalMentions] = useState<
    ArtifactMentionDraft[]
  >([])
  const [mentionFeedback, setMentionFeedback] = useState<string | null>(null)
  const [mentionPickerActive, setMentionPickerActive] = useState(false)
  const [activeQueryRange, setActiveQueryRange] = useState<{
    start: number
    end: number
    query: string
  } | null>(null)
  const [pickerSelectedIndex, setPickerSelectedIndex] = useState(0)

  const mentions = mentionsValue ?? internalMentions
  const setMentions = (newMentions: ArtifactMentionDraft[]) => {
    if (mentionsValue === undefined) {
      setInternalMentions(newMentions)
    }
    onMentionsChange?.(newMentions)
  }

  const modelId = modelValue ?? internalModelId
  const changeModel = (id: string) => {
    if (modelValue === undefined) {
      setInternalModelId(id)
    }
    onModelChange?.(id)
  }

  const rawSkillId = skillValue ?? internalSkillId
  const skillId = resolveEnabledSkillId(rawSkillId)
  const changeSkill = (id: string) => {
    const next = resolveEnabledSkillId(id)
    setSkillResetNotice(false)
    if (skillValue === undefined) {
      setInternalSkillId(next)
    }
    onSkillChange?.(next)
  }
  useEffect(() => {
    if (rawSkillId === skillId) return
    if (skillValue === undefined) setInternalSkillId(skillId)
    onSkillChange?.(skillId)
  }, [rawSkillId, skillId, skillValue, onSkillChange])
  useEffect(() => {
    if (!skillResetNotice) return
    const timer = window.setTimeout(() => setSkillResetNotice(false), 6000)
    return () => window.clearTimeout(timer)
  }, [skillResetNotice])
  const catalog = useModelCatalog()
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const sendingRef = useRef(false)
  const promptHistoryNavigationRef = useRef<{
    conversationId?: string
    navigation: PromptHistoryNavigation
  } | null>(null)
  const pendingHistorySelectionRef = useRef<{
    value: string
    start: number
    end: number
  } | null>(null)

  const [attachments, setAttachments] = useState<PreviewAttachment[]>([])
  const [attachmentIds, setAttachmentIds] = useState<string[]>([])
  const [dragOver, setDragOver] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const [enableWebSearch, setEnableWebSearch] = useState(false)

  const appliedHeightRef = useRef(0)

  const resizeTextarea = useCallback(() => {
    const el = textareaRef.current
    if (!el) return
    const applied = appliedHeightRef.current
    let scrollHeight = el.scrollHeight
    let collapsed = false
    // scrollHeight never reports less than the current box height, so a shrink
    // can only be measured after collapsing. Growth needs no extra reflow.
    if (
      applied > MIN_TEXTAREA_HEIGHT &&
      (applied >= MAX_TEXTAREA_HEIGHT || scrollHeight <= applied)
    ) {
      el.style.height = '0px'
      scrollHeight = el.scrollHeight
      collapsed = true
    }
    const nextHeight = Math.max(
      MIN_TEXTAREA_HEIGHT,
      Math.min(scrollHeight, MAX_TEXTAREA_HEIGHT),
    )
    if (collapsed || nextHeight !== applied) {
      appliedHeightRef.current = nextHeight
      el.style.height = `${nextHeight}px`
    }
    const nextOverflow =
      scrollHeight > (el.clientHeight || nextHeight) ? 'auto' : 'hidden'
    if (el.style.overflowY !== nextOverflow) {
      el.style.overflowY = nextOverflow
    }
  }, [])

  const prevInitialContentRef = useRef(initialContent)
  useEffect(() => {
    if (prevInitialContentRef.current === initialContent) return
    prevInitialContentRef.current = initialContent
    if (isControlled) return
    // Parent echoed the value this composer just emitted: the composer owns
    // the text while typing, so re-adopting it would bounce every keystroke.
    if (initialContent === lastEmittedRef.current) return
    // Adopt genuine external changes (restored guest draft, starter reset)
    // only while the user has not diverged from the applied content.
    if (
      !internalContent ||
      internalContent === appliedInitialContentRef.current
    ) {
      appliedInitialContentRef.current = initialContent
      lastEmittedRef.current = null
      setInternalContent(initialContent)
    }
  }, [initialContent, isControlled, internalContent])

  useLayoutEffect(() => {
    void content
    resizeTextarea()
    const pendingSelection = pendingHistorySelectionRef.current
    if (!pendingSelection) return
    if (pendingSelection.value !== content) {
      pendingHistorySelectionRef.current = null
      return
    }
    textareaRef.current?.setSelectionRange(
      pendingSelection.start,
      pendingSelection.end,
    )
    pendingHistorySelectionRef.current = null
  }, [content, resizeTextarea])

  useEffect(() => {
    if (autoFocusInput && !window.matchMedia?.('(pointer: coarse)').matches)
      textareaRef.current?.focus()
  }, [autoFocusInput])

  useEffect(() => {
    const viewport = window.visualViewport
    viewport?.addEventListener('resize', resizeTextarea)
    window.addEventListener('resize', resizeTextarea)
    return () => {
      viewport?.removeEventListener('resize', resizeTextarea)
      window.removeEventListener('resize', resizeTextarea)
    }
  }, [resizeTextarea])

  // Poll attachments processing status when any is pending/processing
  useEffect(() => {
    if (!conversationId) return
    const hasProcessing = attachments.some(
      (a) =>
        a.processingStatus === 'processing' ||
        a.processingStatus === 'pending' ||
        a.uploading,
    )
    if (!hasProcessing) return
    const interval = setInterval(async () => {
      try {
        const res = await fetch(
          `/api/attachments?conversationId=${encodeURIComponent(conversationId)}`,
        )
        if (!res.ok) return
        const rows = (await res.json()) as Array<{
          id: string
          processingStatus: string
          fileName: string
          mimeType: string
          fileSize: number
        }>
        setAttachments((prev) =>
          prev.map((p) => {
            const updated = rows.find((r) => r.id === p.id)
            if (updated) {
              return {
                ...p,
                processingStatus: updated.processingStatus,
                fileName: updated.fileName,
                mimeType: updated.mimeType,
                fileSize: updated.fileSize,
                uploading: false,
              }
            }
            return { ...p, uploading: false }
          }),
        )
      } catch {
        // ignore polling errors
      }
    }, 2000)
    return () => clearInterval(interval)
  }, [attachments, conversationId])

  const compareTotal = compareModelIds.reduce((sum, id) => {
    const m = catalog.find((x) => x.id === id)
    if (!m) return sum
    const cost =
      m.creditCost === null
        ? 0
        : typeof m.creditCost === 'number'
          ? m.creditCost
          : m.creditCost.max
    return sum + cost
  }, 0)
  const compareInsufficient = credits < compareTotal
  const attachmentsReady = attachments.every(
    (attachment) =>
      !attachment.processingStatus ||
      attachment.processingStatus === 'completed',
  )
  const hasContent = content.trim().length > 0 || attachmentIds.length > 0
  const designBlocked = Boolean(
    designDraftPending || (designContext && compareEnabled),
  )
  const canSendCompare =
    !designBlocked &&
    canSendCompareWith(compareModelIds, {
      hasContent: hasContent && attachmentsReady,
      enoughCredits: !compareInsufficient,
      idle: !isStreaming && !uploading && !disabled,
    })
  const canSendNormal =
    hasContent &&
    attachmentsReady &&
    !isStreaming &&
    !uploading &&
    !disabled &&
    !designBlocked

  async function handleFiles(fileList: FileList | File[]) {
    const files = Array.from(fileList as FileList)
    if (files.length === 0) return
    if (!conversationId) {
      setError('Buat percakapan terlebih dahulu sebelum upload file')
      return
    }
    if (attachments.length + files.length > 5) {
      setError('Maksimum 5 file per pesan')
      return
    }
    const hasImageUpload = files.some(
      (f) =>
        f.type.startsWith('image/') ||
        /\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(f.name),
    )
    if (hasImageUpload) {
      if (compareEnabled) {
        const nonVisionModels = compareModelIds
          .map((id) => findCatalogEntry(catalog, id))
          .filter((m) => m && !m.capabilities.vision)
        if (nonVisionModels.length > 0) {
          setError(
            `Model ${nonVisionModels.map((m) => m?.displayName).join(', ')} tidak mendukung input gambar (vision). Hapus dari mode bandingkan atau pilih model dengan dukungan vision.`,
          )
          return
        }
      } else {
        const currentModel = findCatalogEntry(catalog, modelId)
        if (currentModel && !currentModel.capabilities.vision) {
          setError(
            `Model ${currentModel.displayName} tidak mendukung input gambar (vision). Pilih model dengan dukungan vision.`,
          )
          return
        }
      }
    }
    setError(null)
    setUploading(true)
    for (const f of files) {
      const tempId = `uploading-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
      setAttachments((prev) => [
        ...prev,
        {
          id: tempId,
          fileName: f.name,
          mimeType: f.type || 'application/octet-stream',
          fileSize: f.size,
          uploading: true,
        },
      ])
      const fd = new FormData()
      fd.append('file', f)
      fd.append('conversationId', conversationId)
      try {
        const res = await fetch('/api/files/upload', {
          method: 'POST',
          body: fd,
        })
        if (!res.ok) {
          const body = await res
            .json()
            .catch(() => ({ message: 'Upload failed' }))
          const msg =
            body.message ||
            body.error ||
            'File upload failed. Please try again.'
          setError(msg)
          setAttachments((prev) => prev.filter((a) => a.id !== tempId))
          continue
        }
        const data = (await res.json()) as {
          id: string
          fileName: string
          mimeType: string
          fileSize: number
          processingStatus?: string
        }
        setAttachments((prev) => {
          const filtered = prev.filter((a) => a.id !== tempId)
          return [
            ...filtered,
            {
              id: data.id,
              fileName: data.fileName,
              mimeType: data.mimeType,
              fileSize: data.fileSize,
              processingStatus: data.processingStatus ?? 'pending',
            },
          ]
        })
        setAttachmentIds((prev) => [...prev, data.id])
      } catch {
        setError('File upload failed. Please try again.')
        setAttachments((prev) => prev.filter((a) => a.id !== tempId))
      }
    }
    setUploading(false)
    // reset file input
    if (fileRef.current) fileRef.current.value = ''
  }

  async function handleRemove(id: string) {
    // Optimistic remove
    const removed = attachments.find((a) => a.id === id)
    setAttachments((prev) => prev.filter((a) => a.id !== id))
    setAttachmentIds((prev) => prev.filter((x) => x !== id))
    if (id.startsWith('uploading-')) return
    try {
      const res = await fetch(`/api/attachments/${id}`, {
        method: 'DELETE',
      })
      if (!res.ok) {
        // fallback to POST on same endpoint with JSON body
        await fetch(`/api/attachments/${id}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id }),
        })
      }
    } catch {
      // ignore; already removed locally
      void removed
    }
  }

  async function handleRetry(id: string) {
    // Optimistic set to processing
    setAttachments((prev) =>
      prev.map((a) =>
        a.id === id ? { ...a, processingStatus: 'processing' } : a,
      ),
    )
    try {
      const res = await fetch('/api/attachments/reprocess', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      })
      if (!res.ok) throw new Error('reprocess failed')
      // After retry, poll will update status; force refresh once
      const listRes = await fetch(
        `/api/attachments?conversationId=${encodeURIComponent(conversationId as string)}`,
      )
      if (listRes.ok) {
        const rows = (await listRes.json()) as Array<{
          id: string
          processingStatus: string
        }>
        const updated = rows.find((r) => r.id === id)
        if (updated) {
          setAttachments((prev) =>
            prev.map((a) =>
              a.id === id
                ? { ...a, processingStatus: updated.processingStatus }
                : a,
            ),
          )
        }
      }
    } catch {
      setAttachments((prev) =>
        prev.map((a) =>
          a.id === id ? { ...a, processingStatus: 'failed' } : a,
        ),
      )
    }
  }

  const mentionCandidates: ArtifactMentionCandidate[] = useMemo(() => {
    return availableArtifacts.map((artifact) => {
      const kindLabel =
        artifact.kind === 'prd'
          ? 'Plan'
          : artifact.kind === 'agent-skill'
            ? 'Agent Skill'
            : artifact.kind === 'design-canvas'
              ? 'Design Canvas'
              : 'Checklist'
      const modelEntry = findCatalogEntry(catalog, artifact.modelId)
      const modelDisplayName = modelEntry?.displayName ?? 'Model AI'
      return {
        artifact,
        kindLabel,
        modelDisplayName,
      }
    })
  }, [availableArtifacts, catalog])

  const filteredCandidates = useMemo(() => {
    if (!activeQueryRange) return []
    return filterArtifactMentions(mentionCandidates, activeQueryRange.query)
  }, [mentionCandidates, activeQueryRange])

  const handleSelectCandidate = (candidate: ArtifactMentionCandidate) => {
    const currentState: ArtifactMentionDraftState = {
      mentions,
      activeQuery: activeQueryRange,
      selectedIndex: pickerSelectedIndex,
      feedback: mentionFeedback,
    }
    const nextState = addArtifactMention(currentState, candidate, 'context')
    setMentions(nextState.mentions)
    setMentionFeedback(nextState.feedback)
    if (activeQueryRange) {
      const replaced = replaceActiveMentionQuery(content, activeQueryRange)
      updateContent(replaced.text)
      setTimeout(() => {
        if (textareaRef.current) {
          textareaRef.current.selectionStart = replaced.caret
          textareaRef.current.selectionEnd = replaced.caret
          textareaRef.current.focus()
        }
      }, 0)
    }
    setMentionPickerActive(false)
    setActiveQueryRange(null)
  }

  const applyPromptHistoryTransition = (
    transition: PromptHistoryTransition,
  ) => {
    promptHistoryNavigationRef.current = transition.navigation
      ? { conversationId, navigation: transition.navigation }
      : null
    pendingHistorySelectionRef.current = {
      value: transition.value,
      start: transition.selectionStart,
      end: transition.selectionEnd,
    }
    updateContent(transition.value)
    const textarea = textareaRef.current
    if (textarea?.value !== transition.value) return
    textarea.setSelectionRange(
      transition.selectionStart,
      transition.selectionEnd,
    )
    pendingHistorySelectionRef.current = null
  }

  const handleSend = () => {
    if (designBlocked) return
    const trimmed = content.trim()
    if (
      sendingRef.current ||
      (!trimmed && attachmentIds.length === 0) ||
      isStreaming ||
      disabled
    )
      return
    const hasImageAttachments = attachments.some(
      (a) =>
        a.mimeType.startsWith('image/') ||
        /\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(a.fileName),
    )
    if (hasImageAttachments) {
      if (compareEnabled) {
        const nonVisionModels = compareModelIds
          .map((id) => findCatalogEntry(catalog, id))
          .filter((m) => m && !m.capabilities.vision)
        if (nonVisionModels.length > 0) {
          setError(
            `Model ${nonVisionModels.map((m) => m?.displayName).join(', ')} tidak mendukung input gambar (vision). Hapus dari mode bandingkan atau gunakan model dengan dukungan vision.`,
          )
          return
        }
      } else {
        const currentModel = findCatalogEntry(catalog, modelId)
        if (currentModel && !currentModel.capabilities.vision) {
          setError(
            `Model ${currentModel.displayName} tidak mendukung input gambar (vision). Pilih model dengan dukungan vision.`,
          )
          return
        }
      }
    }

    const payloadMentions: ArtifactMentionInput[] = mentions.map((m) => ({
      artifactId: m.artifactId,
      versionId: m.versionId,
      mode: m.mode,
      ...(m.frameId ? { frameId: m.frameId } : {}),
    }))
    if (designContext) {
      const index = payloadMentions.findIndex(
        (m) => m.artifactId === designContext.artifactId,
      )
      const target: ArtifactMentionInput = {
        artifactId: designContext.artifactId,
        versionId: designContext.versionId,
        mode: 'revise',
        frameId: designContext.frameId,
      }
      if (index >= 0) payloadMentions[index] = target
      else payloadMentions.unshift(target)
    }

    sendingRef.current = true
    setTimeout(() => {
      sendingRef.current = false
    }, 0)

    if (compareEnabled) {
      if (!canSendCompare) return
      if (onSendCompare)
        onSendCompare(
          trimmed,
          compareModelIds,
          skillId,
          attachmentIds,
          enableWebSearch,
          payloadMentions,
        )
      else
        onSend(
          trimmed,
          compareModelIds.join(','),
          skillId,
          attachmentIds,
          enableWebSearch,
          payloadMentions,
        )
    } else {
      onSend(
        trimmed,
        modelId,
        skillId,
        attachmentIds,
        enableWebSearch,
        payloadMentions,
      )
    }
    promptHistoryNavigationRef.current = null
    pendingHistorySelectionRef.current = null
    updateContent('')
    setAttachments([])
    setAttachmentIds([])
    setMentions([])
    setMentionPickerActive(false)
    setActiveQueryRange(null)
    setMentionFeedback(null)
    setError(null)
    if (textareaRef.current) {
      textareaRef.current.style.height = `${MIN_TEXTAREA_HEIGHT}px`
      textareaRef.current.style.overflowY = 'hidden'
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (
      mentionPickerActive &&
      filteredCandidates.length > 0 &&
      !e.nativeEvent.isComposing &&
      !e.shiftKey &&
      !e.ctrlKey &&
      !e.altKey &&
      !e.metaKey
    ) {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setPickerSelectedIndex((prev) => (prev + 1) % filteredCandidates.length)
        return
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        setPickerSelectedIndex(
          (prev) =>
            (prev - 1 + filteredCandidates.length) % filteredCandidates.length,
        )
        return
      }
      if (e.key === 'Enter') {
        e.preventDefault()
        const target = filteredCandidates[pickerSelectedIndex]
        if (target) {
          handleSelectCandidate(target)
        }
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        setMentionPickerActive(false)
        setActiveQueryRange(null)
        return
      }
    }

    if (mentionPickerActive && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      return
    }

    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      if (
        e.nativeEvent.isComposing ||
        e.shiftKey ||
        e.ctrlKey ||
        e.altKey ||
        e.metaKey
      ) {
        return
      }

      const textarea = e.currentTarget
      if (textarea.selectionStart !== textarea.selectionEnd) return

      let activeNavigation = promptHistoryNavigationRef.current
      if (activeNavigation?.conversationId !== conversationId) {
        promptHistoryNavigationRef.current = null
        activeNavigation = null
      }

      if (activeNavigation) {
        const transition = stepPromptHistoryNavigation(
          activeNavigation.navigation,
          e.key === 'ArrowUp' ? 'older' : 'newer',
        )
        if (!transition) return
        e.preventDefault()
        applyPromptHistoryTransition(transition)
        return
      }

      if (
        e.key !== 'ArrowUp' ||
        (textarea.value.length > 0 && textarea.selectionStart !== 0)
      ) {
        return
      }

      const transition = beginPromptHistoryNavigation(
        promptHistory,
        textarea.value,
        textarea.selectionStart,
        textarea.selectionEnd,
      )
      if (!transition) return
      e.preventDefault()
      applyPromptHistoryTransition(transition)
      return
    }

    if (e.key === 'Backspace' && !content && mentions.length > 0) {
      const last = mentions[mentions.length - 1]
      if (last) {
        setMentions(mentions.slice(0, -1))
        return
      }
    }

    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      handleSend()
    }
  }

  const handleInput = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value
    promptHistoryNavigationRef.current = null
    pendingHistorySelectionRef.current = null
    updateContent(val)
    const caret = e.target.selectionStart ?? val.length
    const query = findActiveMentionQuery(val, caret)
    if (query && availableArtifacts.length > 0) {
      setActiveQueryRange((current) =>
        current &&
        current.start === query.start &&
        current.end === query.end &&
        current.query === query.query
          ? current
          : query,
      )
      setMentionPickerActive((current) => (current ? current : true))
      setPickerSelectedIndex((current) => (current === 0 ? current : 0))
    } else {
      setActiveQueryRange((current) => (current === null ? current : null))
      setMentionPickerActive((current) => (current ? false : current))
    }
  }

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault()
    setDragOver(true)
  }
  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault()
    // only set false if leaving the container, not child
    if (e.currentTarget === e.target) setDragOver(false)
    // fallback: if relatedTarget is null or outside
    if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOver(false)
  }
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault()
  }
  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setDragOver(false)
    if (e.dataTransfer.files) void handleFiles(e.dataTransfer.files)
  }

  return (
    <div
      className={
        placement === 'fixed'
          ? 'fixed bottom-0 left-0 right-0 z-30 bg-pure-white/95 backdrop-blur-md p-4 pb-[max(1rem,env(safe-area-inset-bottom))] lg:left-[280px]'
          : 'w-full'
      }
    >
      <div className="mx-auto max-w-[860px] space-y-2">
        {/* biome-ignore lint/a11y/noStaticElementInteractions: composer drag container */}
        <div
          data-testid="composer"
          onDragEnter={handleDragEnter}
          onDragLeave={handleDragLeave}
          onDragOver={handleDragOver}
          onDrop={handleDrop}
          className="@container relative flex min-h-0 max-h-[var(--composer-max-height,none)] flex-col gap-2 rounded-xl border border-hairline-strong bg-pure-white p-2.5 dark:shadow-[0_4px_12px_rgba(0,0,0,0.07)] transition-colors duration-200 focus-within:border-ink/30"
        >
          {dragOver && (
            <div
              data-testid="drag-overlay"
              className="absolute inset-0 z-10 flex items-center justify-center rounded-xl border-2 border-dashed border-ink/40 bg-paper text-[15px] font-medium text-stone"
            >
              Drop files here
            </div>
          )}
          {mentionPickerActive && (
            <ArtifactMentionPicker
              candidates={filteredCandidates}
              selectedIndex={pickerSelectedIndex}
              onSelect={handleSelectCandidate}
              onClose={() => {
                setMentionPickerActive(false)
                setActiveQueryRange(null)
              }}
            />
          )}
          <div className="min-h-0 space-y-2 overflow-y-auto overscroll-contain">
            {compareEnabled && compareModelIds.length >= 2 && (
              <div
                data-testid="composer-compare-status"
                className="flex items-center justify-between border-b border-hairline/60 px-1 pb-1.5 text-[12px]"
              >
                <span
                  data-testid="composer-compare-banner"
                  className="flex items-center gap-1.5 font-medium text-ink/75"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-notion-blue" />
                  <span>{compareModelIds.length} model</span>
                  <span className="text-stone/40">•</span>
                  <span className="font-semibold text-ink">
                    {compareTotal} kredit
                  </span>
                </span>
                {compareInsufficient && (
                  <span className="text-[11px] font-medium text-coral">
                    Butuh {compareTotal} (Sisa {credits})
                  </span>
                )}
              </div>
            )}
            {designContext && (
              <div className="flex min-w-0 items-center gap-2 px-1 pb-1">
                <span className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-md border border-hairline bg-paper px-2 py-1 text-xs text-ink">
                  <PanelsTopLeft
                    size={14}
                    className="shrink-0"
                    aria-hidden="true"
                  />
                  <span className="truncate">{designContext.frameName}</span>
                  <button
                    type="button"
                    onClick={onRemoveDesignContext}
                    aria-label="Hapus konteks frame"
                    title="Hapus konteks frame"
                    className="shrink-0 rounded p-0.5 text-stone hover:text-ink"
                  >
                    <X size={13} />
                  </button>
                </span>
              </div>
            )}
            {designBlocked && (
              <p role="status" className="px-1 text-xs text-stone">
                {designDraftPending
                  ? 'Simpan atau batalkan perubahan desain sebelum mengirim pesan.'
                  : 'Revisi Design Canvas tersedia dalam mode satu model.'}
              </p>
            )}
            {mentions.length > 0 && (
              <ArtifactMentionChips
                mentions={mentions}
                onRemove={(id) => {
                  const nextState = removeArtifactMention(
                    {
                      mentions,
                      activeQuery: activeQueryRange,
                      selectedIndex: pickerSelectedIndex,
                      feedback: mentionFeedback,
                    },
                    id,
                  )
                  setMentions(nextState.mentions)
                  setMentionFeedback(nextState.feedback)
                }}
                onModeChange={(id, mode) => {
                  const nextState = setArtifactMentionMode(
                    {
                      mentions,
                      activeQuery: activeQueryRange,
                      selectedIndex: pickerSelectedIndex,
                      feedback: mentionFeedback,
                    },
                    id,
                    mode,
                  )
                  setMentions(nextState.mentions)
                  setMentionFeedback(nextState.feedback)
                }}
              />
            )}
            {mentionFeedback && (
              <div
                role="alert"
                className="rounded-md border border-amber-200 bg-amber-50 px-3 py-1.5 text-[12px] text-amber-800"
              >
                {mentionFeedback}
              </div>
            )}
            {attachments.length > 0 && (
              <AttachmentPreview
                attachments={attachments}
                onRemove={handleRemove}
                onRetry={handleRetry}
              />
            )}
            {skillResetNotice && (
              <p
                data-testid="skill-reset-notice"
                role="status"
                className="px-3 pb-1 text-[12px] text-stone"
              >
                Skill sebelumnya dinonaktifkan. Beralih ke Tanpa skill.
              </p>
            )}
            {error && (
              <div
                data-testid="composer-error"
                className="rounded-md border border-hairline bg-paper px-3 py-2 text-[13px] text-ink"
              >
                {error}
              </div>
            )}
            <div className="px-2 pt-1">
              <textarea
                ref={textareaRef}
                value={content}
                onChange={handleInput}
                onKeyDown={handleKeyDown}
                placeholder={
                  SKILLS.find((s) => s.id === skillId)?.example ??
                  'Tanyakan apa saja ke ZonaLLM...'
                }
                rows={1}
                data-testid="composer-input"
                className="min-h-[56px] max-h-[min(240px,30dvh)] sm:max-h-[240px] w-full resize-none bg-transparent text-[16px] sm:text-[15px] leading-[1.5] text-ink placeholder:text-ink/35 focus:outline-none"
              />
            </div>
          </div>
          <div
            data-testid="composer-toolbar"
            className="grid min-w-0 shrink-0 grid-cols-[minmax(0,1fr)_auto] items-end gap-1.5 px-1 pt-1 @[31rem]:grid-cols-[auto_minmax(0,1fr)_auto] @[31rem]:items-center"
          >
            <div className="col-span-2 min-w-0 @[31rem]:col-span-1">
              <ModelSelector
                value={modelId}
                onChange={changeModel}
                credits={credits}
                planId={planId}
                compareEnabled={compareEnabled}
                onCompareEnabledChange={(enabled) => {
                  if (enabled && !skillSupportsCompare(skillId)) {
                    changeSkill('none')
                  }
                  onCompareEnabledChange?.(enabled)
                }}
                compareModelIds={compareModelIds}
                onCompareModelIdsChange={(ids) =>
                  onCompareModelIdsChange?.(ids)
                }
              />
            </div>
            <div
              data-testid="composer-secondary-controls"
              className="flex min-w-0 items-center gap-1.5"
            >
              <SkillSelector
                value={skillId}
                onChange={changeSkill}
                compareEnabled={compareEnabled}
              />
              <input
                ref={fileRef}
                type="file"
                hidden
                accept=".pdf,.docx,.txt,.csv,image/png,image/jpeg,image/webp"
                multiple
                onChange={(e) => {
                  if (e.target.files) void handleFiles(e.target.files)
                }}
                data-testid="file-input"
              />
              <button
                type="button"
                data-testid="attachment-btn"
                onClick={() => {
                  if (guest) {
                    onSignIn?.()
                    return
                  }
                  fileRef.current?.click()
                }}
                className="flex h-10 w-10 @[31rem]:h-8 @[31rem]:w-8 shrink-0 items-center justify-center rounded-full border border-hairline bg-pure-white text-ink/70 transition-all duration-200 hover:bg-ink/5 hover:text-ink active:scale-95"
                title={guest ? 'Masuk untuk melampirkan file' : 'Attachment'}
                aria-label="Attach file"
              >
                {uploading ? (
                  <HugeiconsIcon
                    icon={Loading03Icon}
                    size={14}
                    strokeWidth={1.75}
                    className="animate-spin"
                  />
                ) : (
                  <HugeiconsIcon
                    icon={Attachment01Icon}
                    size={15}
                    strokeWidth={1.75}
                  />
                )}
              </button>
              <button
                type="button"
                data-testid="web-toggle"
                aria-pressed={enableWebSearch}
                onClick={() => setEnableWebSearch((v) => !v)}
                className={`flex h-10 w-10 @[31rem]:h-8 @[31rem]:w-8 shrink-0 items-center justify-center rounded-full border transition-all duration-200 active:scale-95 ${
                  enableWebSearch
                    ? 'border-notion-blue/40 bg-sky-tint text-notion-blue shadow-none'
                    : 'border-hairline bg-pure-white text-ink/60 hover:bg-ink/5 hover:text-ink'
                }`}
                title={
                  enableWebSearch
                    ? 'Pencarian web aktif — model akan mencari informasi terkini'
                    : 'Aktifkan pencarian web via Tavily'
                }
                aria-label={
                  enableWebSearch
                    ? 'Matikan pencarian web'
                    : 'Aktifkan pencarian web'
                }
              >
                <HugeiconsIcon
                  icon={GlobalSearchIcon}
                  size={15}
                  strokeWidth={1.75}
                />
              </button>
            </div>
            <div className="flex shrink-0 justify-end items-center">
              {isStreaming ? (
                <button
                  type="button"
                  data-testid="stop-button"
                  onClick={onStop}
                  className="flex h-10 w-10 @[31rem]:h-8 @[31rem]:w-8 shrink-0 items-center justify-center rounded-full bg-ink text-pure-white transition-all duration-200 hover:bg-ink/80 active:scale-95"
                  aria-label="Stop generation"
                >
                  <HugeiconsIcon
                    icon={StopIcon}
                    size={14}
                    strokeWidth={1.75}
                    fill="currentColor"
                  />
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="send-button"
                  onClick={handleSend}
                  disabled={compareEnabled ? !canSendCompare : !canSendNormal}
                  className="flex h-10 w-10 @[31rem]:h-8 @[31rem]:w-8 shrink-0 items-center justify-center rounded-full bg-accent text-white transition-all duration-200 hover:bg-accent-hover active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
                  aria-label="Send message"
                >
                  <HugeiconsIcon
                    icon={ArrowUp02Icon}
                    size={16}
                    strokeWidth={2}
                  />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
