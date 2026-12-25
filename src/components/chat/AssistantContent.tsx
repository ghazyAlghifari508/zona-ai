import { type ReactNode, useMemo } from 'react'
import { resolveChecklistDisplay } from '@/lib/chat/checklist'
import {
  parseResponseParts,
  type ResponsePart,
} from '@/lib/generative-ui/parts'
import { ChecklistView } from './ChecklistView'
import { GenerativeUiPart } from './generative-ui/GenerativeUiPart'
import { VisualizationPart } from './generative-ui/visual/VisualizationPart'
import { TypingDots } from './TypingDots'

type Props = {
  content: string
  contentParts?: ResponsePart[]
  isStreaming: boolean
  storageKey: string
  modelLabel?: string
  renderMarkdown: (content: string) => ReactNode
}

export function AssistantContent({
  content,
  contentParts,
  isStreaming,
  storageKey,
  modelLabel,
  renderMarkdown,
}: Props) {
  const display = resolveChecklistDisplay(content, isStreaming)
  const parsed = useMemo(
    () => parseResponseParts(content, { streaming: isStreaming }),
    [content, isStreaming],
  )

  if (display?.status === 'pending') return <TypingDots />
  if (display?.status === 'ready') {
    return (
      <ChecklistView checklist={display.checklist} storageKey={storageKey} />
    )
  }

  const rawParts =
    contentParts && contentParts.length > 0 ? contentParts : parsed.parts
  const parts = rawParts.filter((part, index) => {
    if (part.kind !== 'ui-fallback' && part.kind !== 'visual-fallback') {
      return true
    }
    return rawParts[index - 1]?.kind !== part.kind
  })
  if (parts.length === 0) return <>{renderMarkdown('')}</>

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {parts.map((part) => {
        if (part.kind === 'text') {
          return (
            <div key={part.id} className="min-w-0">
              {renderMarkdown(part.text)}
            </div>
          )
        }
        if (part.kind === 'ui') {
          return (
            <GenerativeUiPart
              key={`${storageKey}:${part.id}`}
              spec={part.spec}
              namespace={`${storageKey}:${part.id}`}
              modelLabel={modelLabel}
            />
          )
        }
        if (part.kind === 'visual') {
          return (
            <VisualizationPart
              key={`${storageKey}:${part.id}`}
              spec={part.spec}
              storageKey={storageKey}
              modelLabel={modelLabel}
            />
          )
        }
        return (
          <p
            key={part.id}
            role="note"
            className="text-[13px] leading-relaxed text-stone"
          >
            {part.kind === 'visual-fallback'
              ? 'Visualisasi tidak dapat ditampilkan.'
              : 'Komponen tidak dapat ditampilkan.'}
          </p>
        )
      })}
    </div>
  )
}
