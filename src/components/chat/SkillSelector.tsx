import {
  ArrowDown01Icon,
  CheckListIcon,
  File01Icon,
  LockKeyIcon,
  Message01Icon,
  SourceCodeIcon,
  Tick01Icon,
} from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { PanelsTopLeft } from 'lucide-react'
import { useState } from 'react'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { isSkillEnabled } from '@/lib/chat/skill-availability'
import {
  getSkillDefinition,
  SKILL_IDS,
  skillSupportsCompare,
} from '@/lib/chat/skills'

const SKILL_ICONS = {
  none: Message01Icon,
  checklist: CheckListIcon,
  'prd-plan': File01Icon,
  'agent-skill': SourceCodeIcon,
  'design-canvas': null,
} as const

function SkillIcon({
  id,
  size,
  className,
}: {
  id: (typeof SKILL_IDS)[number]
  size: number
  className: string
}) {
  if (id === 'design-canvas') {
    return (
      <PanelsTopLeft
        size={size}
        strokeWidth={1.75}
        className={className}
        aria-hidden="true"
      />
    )
  }
  const icon = SKILL_ICONS[id]
  return (
    <HugeiconsIcon
      icon={icon}
      size={size}
      strokeWidth={1.75}
      className={className}
    />
  )
}

export const SKILLS = SKILL_IDS.map((id) => getSkillDefinition(id))

type Props = {
  value: string
  onChange: (id: string) => void
  compareEnabled?: boolean
}

export function SkillSelector({ value, onChange, compareEnabled }: Props) {
  const [open, setOpen] = useState(false)
  const selected = SKILLS.find((s) => s.id === value) ?? SKILLS[0]

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-testid="skill-selector-trigger"
          className="flex h-10 @[31rem]:h-8 min-w-0 shrink items-center gap-1 rounded-full border border-hairline bg-pure-white px-2 text-ink transition-all duration-200 hover:bg-ink/5 active:scale-95 @[27rem]:gap-1.5 @[27rem]:px-2.5 max-w-[140px] @[27rem]:max-w-[200px]"
        >
          <SkillIcon id={selected.id} size={14} className="shrink-0 text-ink" />
          <span className="min-w-0 truncate text-[12px] font-medium tracking-[-0.01em] @[27rem]:text-[13px]">
            {selected.label}
          </span>
          <HugeiconsIcon
            icon={ArrowDown01Icon}
            size={13}
            strokeWidth={1.75}
            className="shrink-0 text-stone"
          />
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
        sideOffset={8}
        className="w-[min(280px,calc(100vw-1.5rem))] rounded-lg border border-hairline bg-pure-white p-2 shadow-[0_8px_24px_rgba(0,0,0,0.08)]"
      >
        <div className="mb-2 px-2 py-1 text-[10px] font-bold tracking-[0.11em] text-stone uppercase">
          PILIH SKILL
        </div>
        <div className="space-y-1">
          {SKILLS.map((s) => {
            const isActive = value === s.id
            const isUnavailable = !isSkillEnabled(s.id)
            const isCompareBlocked =
              !isUnavailable && !skillSupportsCompare(s.id) && compareEnabled
            const isDisabled = isUnavailable || isCompareBlocked
            const tooltip = isUnavailable
              ? 'Fitur sementara dinonaktifkan.'
              : isCompareBlocked
                ? 'Hanya tersedia untuk mode single model'
                : undefined
            return (
              <button
                key={s.id}
                type="button"
                data-testid={`skill-option-${s.id}`}
                aria-label={
                  isUnavailable
                    ? `${s.label}: Fitur sementara dinonaktifkan.`
                    : undefined
                }
                disabled={isDisabled}
                onClick={() => {
                  if (isDisabled) return
                  onChange(s.id)
                  setOpen(false)
                }}
                title={tooltip}
                className={`flex w-full items-center gap-3 rounded-md px-3 py-2 text-left transition-colors duration-200 ${
                  isUnavailable
                    ? 'cursor-not-allowed opacity-50'
                    : isCompareBlocked
                      ? 'cursor-not-allowed opacity-40'
                      : isActive
                        ? 'bg-paper'
                        : 'hover:bg-ink/5'
                }`}
              >
                <SkillIcon
                  id={s.id}
                  size={16}
                  className={isUnavailable ? 'text-stone' : 'text-ink'}
                />
                <div className="flex-1">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`text-[14px] font-bold tracking-[-0.015em] ${
                        isUnavailable ? 'text-stone' : 'text-ink'
                      }`}
                    >
                      {s.label}
                    </span>
                    {isCompareBlocked && (
                      <span className="rounded bg-paper px-1.5 py-0.2 font-mono text-[9px] font-medium uppercase text-stone">
                        Single Only
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-stone">
                    {isCompareBlocked
                      ? 'Tidak tersedia di Compare Mode'
                      : s.desc}
                  </div>
                </div>
                {isUnavailable ? (
                  <HugeiconsIcon
                    icon={LockKeyIcon}
                    size={14}
                    strokeWidth={1.75}
                    className="shrink-0 text-stone"
                    aria-hidden="true"
                  />
                ) : (
                  isActive &&
                  !isDisabled && (
                    <HugeiconsIcon
                      icon={Tick01Icon}
                      size={16}
                      strokeWidth={1.75}
                      className="text-notion-blue"
                    />
                  )
                )}
              </button>
            )
          })}
        </div>
      </PopoverContent>
    </Popover>
  )
}
