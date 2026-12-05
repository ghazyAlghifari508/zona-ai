import { Toggle } from '@base-ui-components/react/toggle'
import { Tooltip } from '@base-ui-components/react/tooltip'
import { BookOpen01Icon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'

type Props = {
  pressed: boolean
  onPressedChange: (pressed: boolean) => void
  testId: string
}

export function CompareReadingToggle({
  pressed,
  onPressedChange,
  testId,
}: Props) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger
        render={
          <Toggle
            pressed={pressed}
            onPressedChange={onPressedChange}
            aria-label="Mode baca"
            data-testid={testId}
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-stone transition-colors hover:bg-ink/5 hover:text-ink data-[pressed]:bg-ink/5 data-[pressed]:text-ink"
          />
        }
      >
        <HugeiconsIcon
          icon={BookOpen01Icon}
          size={14}
          strokeWidth={1.75}
          aria-hidden="true"
        />
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Positioner sideOffset={6}>
          <Tooltip.Popup className="rounded-md bg-ink px-2 py-1 text-[12px] font-medium text-pure-white">
            {pressed ? 'Selesai membaca (Esc)' : 'Baca respons penuh'}
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}
