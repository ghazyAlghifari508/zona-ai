import {
  Children,
  type ComponentProps,
  type ComponentType,
  createContext,
  isValidElement,
  memo,
  type ReactNode,
  useContext,
  useMemo,
  useState,
} from 'react'
import ReactMarkdown from 'react-markdown'
import rehypeHighlight from 'rehype-highlight'
import rehypeKatex from 'rehype-katex'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import { createChecklistItemId } from '@/lib/artifacts/checklist-toggle'
import { isAllowedImageSrc } from '@/lib/chat/image-policy'
import { normalizeInlineMath } from '@/lib/chat/inline-math'
import { chatMathOptions, chatMathRemarkOptions } from '@/lib/chat/math'
import {
  chatHighlightOptions,
  extractRawText,
} from '@/lib/chat/syntax-highlight'
import {
  createCitationRehypePlugin,
  trimTrailingPartialCitation,
} from '@/lib/search/citations'
import { CodeBlock } from './CodeBlock'
import { InlineCitationChip, useCitationSources } from './InlineCitation'
import { MermaidBlock } from './MermaidBlock'

export const CHAT_MARKDOWN_PLUGINS: NonNullable<
  ComponentProps<typeof ReactMarkdown>['rehypePlugins']
> = [
  [
    rehypeSanitize,
    {
      ...defaultSchema,
      attributes: {
        ...defaultSchema.attributes,
        li: [...(defaultSchema.attributes?.li ?? []), 'data-task-id'],
      },
    },
  ],
  [rehypeKatex, chatMathOptions],
  [rehypeHighlight, chatHighlightOptions],
]

export const CHAT_MARKDOWN_REMARK_PLUGINS: NonNullable<
  ComponentProps<typeof ReactMarkdown>['remarkPlugins']
> = [remarkGfm, remarkStableChecklistIds, [remarkMath, chatMathRemarkOptions]]

export type MarkdownComponentOptions = {
  taskOverrides?: Record<string, boolean>
  onToggleTask?: (itemId: string, checked: boolean) => void
}

type TaskContextValue = MarkdownComponentOptions & {
  occurrenceMap: Map<string, number>
}

type MarkdownNode = {
  type: string
  value?: unknown
  checked?: unknown
  children?: MarkdownNode[]
  data?: { hProperties?: Record<string, unknown> }
}

function findChecklistTaskId(node: MarkdownNode): string | undefined {
  if (node.type === 'html' && typeof node.value === 'string') {
    const match = /<!--\s*zona-checklist-id:([a-zA-Z0-9_-]{1,80})\s*-->/.exec(
      node.value,
    )
    if (match?.[1]) return match[1]
  }
  for (const child of node.children ?? []) {
    const found = findChecklistTaskId(child)
    if (found) return found
  }
  return undefined
}

function removeChecklistTaskId(node: MarkdownNode): void {
  if (!node.children) return
  node.children = node.children.filter((child) => {
    if (child.type !== 'html' || typeof child.value !== 'string') return true
    return !/<!--\s*zona-checklist-id:[a-zA-Z0-9_-]{1,80}\s*-->/.test(
      child.value,
    )
  })
  for (const child of node.children) removeChecklistTaskId(child)
}

function remarkStableChecklistIds() {
  return (tree: MarkdownNode) => {
    const visit = (node: MarkdownNode) => {
      if (node.type === 'listItem' && typeof node.checked === 'boolean') {
        const itemId = findChecklistTaskId(node)
        if (itemId) {
          node.data = {
            ...node.data,
            hProperties: {
              ...node.data?.hProperties,
              'data-task-id': itemId,
            },
          }
          removeChecklistTaskId(node)
        }
      }
      for (const child of node.children ?? []) visit(child)
    }
    visit(tree)
  }
}

const TaskContext = createContext<TaskContextValue>({
  occurrenceMap: new Map<string, number>(),
})

function isTaskCheckbox(child: ReactNode): boolean {
  if (!isValidElement<{ checked?: boolean; type?: string }>(child)) return false
  return child.props.type === 'checkbox' || child.props.checked !== undefined
}

type MarkdownTaskListItemProps = ComponentProps<'li'> & {
  'data-task-id'?: string
}

function TaskListItem({
  children,
  className,
  'data-task-id': stableTaskId,
  ...props
}: MarkdownTaskListItemProps) {
  const { taskOverrides, onToggleTask, occurrenceMap } = useContext(TaskContext)

  if (!className?.includes('task-list-item')) {
    return (
      <li className={className} {...props}>
        {children}
      </li>
    )
  }

  let baseChecked = false
  const inlineChildren: ReactNode[] = []
  const blockChildren: ReactNode[] = []

  Children.forEach(children, (child) => {
    if (isTaskCheckbox(child)) {
      if (isValidElement<{ checked?: boolean }>(child)) {
        baseChecked = Boolean(child.props.checked)
      }
      return
    }
    if (isValidElement(child) && (child.type === 'ul' || child.type === 'ol')) {
      blockChildren.push(child)
      return
    }
    inlineChildren.push(child)
  })

  const rawText = extractRawText(inlineChildren).trim()
  const baseSlug =
    rawText
      .toLowerCase()
      .replace(/^\s*[-*]?\s*\[[ xX]\]\s*/g, '')
      .replace(/\[[ xX]\]/g, '')
      .replace(/[^\p{L}\p{N}\s-]/gu, '')
      .trim()
      .replace(/\s+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'item'
  const occurrence = occurrenceMap.get(baseSlug) ?? 0
  occurrenceMap.set(baseSlug, occurrence + 1)
  const itemId =
    typeof stableTaskId === 'string' &&
    /^[a-zA-Z0-9_-]{1,80}$/.test(stableTaskId)
      ? stableTaskId
      : createChecklistItemId(rawText, occurrence)
  const isChecked =
    taskOverrides && Object.hasOwn(taskOverrides, itemId)
      ? taskOverrides[itemId]
      : baseChecked

  return (
    <li
      className={className}
      data-testid={`task-item-${itemId}`}
      data-completed={isChecked}
      {...props}
    >
      <label
        className={`group inline-flex w-full items-start gap-2.5 ${
          onToggleTask ? 'cursor-pointer select-none' : 'cursor-default'
        }`}
      >
        <input
          type="checkbox"
          checked={isChecked}
          disabled={!onToggleTask}
          onChange={(e) => {
            e.stopPropagation()
            onToggleTask?.(itemId, e.target.checked)
          }}
          onClick={(e) => e.stopPropagation()}
          className={`mt-1 h-4 w-4 shrink-0 rounded border border-hairline accent-notion-blue ${
            onToggleTask ? 'cursor-pointer' : 'cursor-default'
          }`}
        />
        <span
          className={`min-w-0 flex-1 transition-colors duration-150 ${
            isChecked ? 'line-through text-stone' : 'text-ink'
          }`}
        >
          {inlineChildren}
        </span>
      </label>
      {blockChildren}
    </li>
  )
}

function renderCode({
  children,
  className,
}: {
  children?: ReactNode
  className?: string
}) {
  const isBlock = Boolean(className) || extractRawText(children).includes('\n')
  if (!isBlock) {
    return <code>{children}</code>
  }
  if (className?.includes('language-mermaid')) {
    return <MermaidBlock code={extractRawText(children)} />
  }
  return <CodeBlock className={className}>{children}</CodeBlock>
}

function renderInput({
  type,
  checked,
  disabled,
  ...rest
}: ComponentProps<'input'>) {
  if (type === 'checkbox') return null
  return <input type={type} checked={checked} disabled={disabled} {...rest} />
}

function UnavailableImage({ alt }: { alt: string }) {
  return (
    <span
      role="img"
      aria-label={alt || 'Gambar tidak tersedia'}
      data-testid="unavailable-image"
      className="my-1 inline-flex max-w-full items-center gap-1.5 rounded border border-hairline bg-paper px-2 py-1 text-[12px] leading-snug text-stone"
    >
      <span className="truncate">
        {alt ? `${alt} — gambar tidak tersedia` : 'Gambar tidak tersedia'}
      </span>
    </span>
  )
}

function SafeImage({ src, alt }: { src?: string; alt?: string }) {
  const [failed, setFailed] = useState(false)
  const label = alt?.trim() ?? ''
  if (failed || !isAllowedImageSrc(src)) {
    return <UnavailableImage alt={label} />
  }
  return (
    <img
      src={src}
      alt={label}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="my-2 h-auto max-w-full rounded-md border border-hairline"
    />
  )
}

function renderTable({
  children,
  className,
  ...props
}: ComponentProps<'table'>) {
  return (
    <div className="chat-table-wrap">
      <table className={className} {...props}>
        {children}
      </table>
    </div>
  )
}

function renderTh({ children, className, ...props }: ComponentProps<'th'>) {
  return (
    <th className={className} {...props}>
      {children}
    </th>
  )
}

function renderTd({ children, className, ...props }: ComponentProps<'td'>) {
  return (
    <td className={className} {...props}>
      {children}
    </td>
  )
}

function ZonaCitationElement({
  'data-cite-index': rawIndex,
}: {
  'data-cite-index'?: string
}) {
  const index = Number(rawIndex)
  if (!Number.isInteger(index) || index < 1) return null
  return <InlineCitationChip index={index} />
}

type ExtendedMarkdownComponents = NonNullable<
  ComponentProps<typeof ReactMarkdown>['components']
> & {
  'zona-citation'?: ComponentType<{ 'data-cite-index'?: string }>
}

const BASE_MARKDOWN_COMPONENTS: ExtendedMarkdownComponents = {
  code: renderCode,
  pre: ({ children }: { children?: ReactNode }) => <>{children}</>,
  li: TaskListItem,
  input: renderInput,
  table: renderTable,
  th: renderTh,
  td: renderTd,
  img: SafeImage,
  'zona-citation': ZonaCitationElement,
}

export const CHAT_MARKDOWN_COMPONENTS = BASE_MARKDOWN_COMPONENTS as NonNullable<
  ComponentProps<typeof ReactMarkdown>['components']
>

export type MarkdownContentProps = MarkdownComponentOptions & {
  text: string
  className?: string
  trimPartialCitations?: boolean
}

export const MarkdownContent = memo(function MarkdownContent({
  text,
  className,
  taskOverrides,
  onToggleTask,
  trimPartialCitations = false,
}: MarkdownContentProps) {
  const citationSources = useCitationSources()
  const citationKey = useMemo(
    () =>
      citationSources.size > 0
        ? Array.from(citationSources.keys())
            .sort((a, b) => a - b)
            .join(',')
        : '',
    [citationSources],
  )
  const rehypePlugins = useMemo(() => {
    if (!citationKey) return CHAT_MARKDOWN_PLUGINS
    const validNumbers = new Set(
      citationKey.split(',').map((part) => Number(part)),
    )
    return [...CHAT_MARKDOWN_PLUGINS, createCitationRehypePlugin(validNumbers)]
  }, [citationKey])
  const mathNormalizedText = useMemo(() => {
    const base = normalizeInlineMath(text)
    return trimPartialCitations ? trimTrailingPartialCitation(base) : base
  }, [text, trimPartialCitations])
  return (
    <div
      className={
        className ??
        'chat-prose max-w-none text-[15px] leading-[1.7] text-ink [overflow-wrap:anywhere]'
      }
    >
      <TaskContext.Provider
        value={{
          taskOverrides,
          onToggleTask,
          occurrenceMap: new Map<string, number>(),
        }}
      >
        <ReactMarkdown
          remarkPlugins={CHAT_MARKDOWN_REMARK_PLUGINS}
          rehypePlugins={rehypePlugins}
          components={CHAT_MARKDOWN_COMPONENTS}
        >
          {mathNormalizedText}
        </ReactMarkdown>
      </TaskContext.Provider>
    </div>
  )
})
