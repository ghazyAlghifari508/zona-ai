import { useEffect, useId, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  buildChecklistCopyText,
  type ChecklistCompletion,
  countCompletedChecklistItems,
  toggleChecklistItem,
} from '@/lib/generative-ui/checklist'
import type { GenerativeUiChecklistProps } from '@/lib/generative-ui/schema'
import { cn } from '@/lib/utils'

export function ChecklistBlock({
  props,
}: {
  props: GenerativeUiChecklistProps
}) {
  const [completion, setCompletion] = useState<ChecklistCompletion>({})
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<number | null>(null)
  const baseId = useId()

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    },
    [],
  )

  const completed = countCompletedChecklistItems(props.items, completion)
  const total = props.items.length
  const showProgress = props.showProgress !== false
  const canReset = props.reset !== false
  const canCopy = props.copy !== false
  const percent = total === 0 ? 0 : Math.round((completed / total) * 100)

  const handleCopy = () => {
    if (typeof navigator === 'undefined' || !navigator.clipboard) return
    void navigator.clipboard
      .writeText(buildChecklistCopyText(props.title, props.items, completion))
      .then(() => {
        setCopied(true)
        if (timerRef.current !== null) window.clearTimeout(timerRef.current)
        timerRef.current = window.setTimeout(() => setCopied(false), 1500)
      })
      .catch(() => {})
  }

  return (
    <section className="flex min-w-0 flex-col gap-2">
      {props.title ? (
        <div className="flex min-w-0 items-baseline justify-between gap-3">
          <h4 className="min-w-0 text-[14px] font-semibold leading-snug text-ink">
            {props.title}
          </h4>
          <span className="shrink-0 text-[12px] tabular-nums text-stone">
            {completed}/{total} selesai
          </span>
        </div>
      ) : (
        <span className="text-[12px] tabular-nums text-stone">
          {completed}/{total} selesai
        </span>
      )}
      {showProgress ? (
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={completed}
          aria-label={props.title ?? 'Progres checklist'}
          className="h-1 w-full overflow-hidden rounded-full bg-ink/10"
        >
          <div
            className={cn(
              'h-full rounded-full transition-[width] duration-200 ease-out',
              completed === total ? 'bg-success' : 'bg-notion-blue',
            )}
            style={{ width: `${percent}%` }}
          />
        </div>
      ) : null}
      <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
        {props.items.map((item, index) => {
          const checked = Boolean(completion[item.id])
          const inputId = `${baseId}-item-${index}`
          return (
            <li key={item.id} className="min-w-0">
              <label
                htmlFor={inputId}
                className="flex w-full cursor-pointer items-start gap-2.5 rounded-md py-1.5 pr-1 transition-colors duration-200 hover:bg-ink/5"
              >
                <input
                  id={inputId}
                  type="checkbox"
                  checked={checked}
                  onChange={() =>
                    setCompletion((current) =>
                      toggleChecklistItem(current, item.id),
                    )
                  }
                  className="mt-[3px] h-4 w-4 shrink-0 cursor-pointer rounded border border-hairline accent-notion-blue"
                />
                <span className="min-w-0 flex-1">
                  <span
                    className={cn(
                      'block text-[14px] leading-relaxed',
                      checked
                        ? 'text-stone line-through decoration-hairline-strong'
                        : 'text-ink',
                    )}
                  >
                    {item.label}
                  </span>
                  {item.description ? (
                    <span className="mt-0.5 block text-[12px] leading-snug text-stone">
                      {item.description}
                    </span>
                  ) : null}
                </span>
              </label>
            </li>
          )
        })}
      </ul>
      {canReset || canCopy ? (
        <div className="flex flex-wrap items-center gap-1">
          {canReset ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setCompletion({})}
            >
              Reset
            </Button>
          ) : null}
          {canCopy ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleCopy}
            >
              {copied ? 'Tersalin' : 'Salin'}
            </Button>
          ) : null}
        </div>
      ) : null}
      {props.caption ? (
        <p className="text-[12px] leading-snug text-stone">{props.caption}</p>
      ) : null}
    </section>
  )
}
