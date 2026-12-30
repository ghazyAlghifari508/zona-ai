import {
  ArrowDown01Icon,
  ImageIcon,
  Search01Icon,
  Tick01Icon,
} from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  Dialog,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { IntelligenceBars } from '@/components/ui/IntelligenceBars'
import { ProviderIcon } from '@/components/ui/ProviderIcons'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { trackAnalyticsEvent } from '@/lib/analytics/analytics'
import {
  isCompareModelBlocked,
  isCompareSelectionValid,
  toggleCompareModel,
} from '@/lib/chat/compare-selection'
import { filterModelCatalogEntry } from '@/lib/models/filter'
import {
  formatAccessClass,
  getModelAvailability,
  hasVerifiedVision,
} from '@/lib/models/presentation'
import type { ModelCatalogEntry } from '@/lib/models/types'
import { isPremiumModel } from '@/lib/pricing/entitlement'
import { hasPremiumAccess, type PlanId } from '@/lib/pricing/plans'
import { cn } from '@/lib/utils'
import { COMPARE_MAX_MODELS, COMPARE_MIN_MODELS } from '@/lib/utils/constants'
import { findCatalogEntry, useModelCatalog } from './useModelCatalog'

const VENDOR_ORDER = [
  'OpenAI',
  'Anthropic',
  'Google',
  'xAI',
  'DeepSeek',
  'NVIDIA',
  'Poolside',
  'SubQ',
  'Alibaba',
  'MiniMax',
  'Meta',
  'Inception Labs',
  'Shanghai AI Lab',
  'Xiaomi',
  'Tencent',
  'Zhipu AI',
]

const MOBILE_SELECTOR_QUERY =
  '(max-width: 767px), (max-width: 1023px) and (max-height: 500px)'

function subscribeToSelectorViewport(callback: () => void) {
  const query = window.matchMedia?.(MOBILE_SELECTOR_QUERY)
  query?.addEventListener('change', callback)
  return () => query?.removeEventListener('change', callback)
}

function useMobileSelector() {
  return useSyncExternalStore(
    subscribeToSelectorViewport,
    () => window.matchMedia?.(MOBILE_SELECTOR_QUERY).matches ?? false,
    () => false,
  )
}

type Props = {
  value: string
  onChange: (id: string) => void
  credits?: number
  planId?: PlanId
  compareEnabled: boolean
  onCompareEnabledChange: (enabled: boolean) => void
  compareModelIds: string[]
  onCompareModelIdsChange: (ids: string[]) => void
}

export function ModelSelector({
  value,
  onChange,
  credits = 100,
  planId = 'free',
  compareEnabled,
  onCompareEnabledChange,
  compareModelIds,
  onCompareModelIdsChange,
}: Props) {
  const mobile = useMobileSelector()
  const titleRef = useRef<HTMLHeadingElement>(null)
  const catalog = useModelCatalog()
  const [open, setOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen)
    if (!nextOpen) {
      setSearchQuery('')
    }
  }

  useEffect(() => {
    if (!open) {
      setSearchQuery('')
    }
  }, [open])

  const hiddenFromSelector = (m: ModelCatalogEntry) => m.status === 'retired'

  const visible = catalog.filter((m) => !hiddenFromSelector(m))
  const filteredVisible = (
    searchQuery.trim()
      ? visible.filter((m) => filterModelCatalogEntry(m, searchQuery))
      : visible
  ).filter((m) => !compareEnabled || !m.isDefault)
  const selected = findCatalogEntry(catalog, value)
  const selectedAvailability = selected ? getModelAvailability(selected) : null

  const isInsufficient = (id: string) => {
    const m = findCatalogEntry(catalog, id)
    if (!m) return false
    const cost =
      m.creditCost === null
        ? 0
        : typeof m.creditCost === 'number'
          ? m.creditCost
          : m.creditCost.max
    return credits < cost
  }

  const toggleCompare = () => {
    const next = !compareEnabled
    onCompareEnabledChange(next)
    if (!next) onCompareModelIdsChange([])
  }

  const toggleCompareModelById = (id: string) => {
    onCompareModelIdsChange(toggleCompareModel(compareModelIds, id))
  }

  const autoModel = filteredVisible.find((m) => m.id === 'auto')
  const nonAutoModels = filteredVisible.filter((m) => m.id !== 'auto')

  const groupedModels = nonAutoModels.reduce<
    Record<string, ModelCatalogEntry[]>
  >((acc, model) => {
    const vendor = model.vendor || 'Lainnya'
    if (!acc[vendor]) acc[vendor] = []
    acc[vendor].push(model)
    return acc
  }, {})

  const sortedVendors = Object.keys(groupedModels).sort((a, b) => {
    const indexA = VENDOR_ORDER.indexOf(a)
    const indexB = VENDOR_ORDER.indexOf(b)
    if (indexA !== -1 && indexB !== -1) return indexA - indexB
    if (indexA !== -1) return -1
    if (indexB !== -1) return 1
    return a.localeCompare(b)
  })

  for (const vendor of sortedVendors) {
    groupedModels[vendor].sort((a, b) => {
      const indexDiff =
        (b.intelligenceIndex ?? -1) - (a.intelligenceIndex ?? -1)
      return indexDiff !== 0
        ? indexDiff
        : a.displayName.localeCompare(b.displayName)
    })
  }

  const renderModelOption = (m: ModelCatalogEntry) => {
    const isSelected = compareEnabled
      ? compareModelIds.includes(m.id)
      : m.id === value
    const availability = getModelAvailability(m)
    const insufficient = isInsufficient(m.id)
    const premiumLocked = isPremiumModel(m) && !hasPremiumAccess(planId)
    const blocked =
      !availability.selectable ||
      insufficient ||
      premiumLocked ||
      (compareEnabled && isCompareModelBlocked(compareModelIds, m.id))
    const shortId = m.id.includes('/') ? m.id.split('/')[1] : null
    const tierLabel = formatAccessClass(m)
    const accessibleName = [
      m.displayName,
      availability.label,
      availability.reason,
      tierLabel,
    ]
      .filter(Boolean)
      .join(' — ')

    return (
      <button
        key={m.id}
        type="button"
        data-testid={`model-option-${m.id}`}
        data-model-id={m.id}
        aria-label={accessibleName}
        aria-disabled={blocked}
        onClick={() => {
          if (blocked) return
          if (compareEnabled) toggleCompareModelById(m.id)
          else {
            onChange(m.id)
            handleOpenChange(false)
          }
        }}
        disabled={blocked}
        title={
          availability.state === 'inactive'
            ? (availability.reason ?? availability.label)
            : insufficient
              ? `Butuh ${m.creditCost === null ? 0 : typeof m.creditCost === 'number' ? m.creditCost : m.creditCost.max} (Sisa ${credits})`
              : premiumLocked
                ? 'Model premium memerlukan paket Pro atau Ultra'
                : undefined
        }
        className={cn(
          'relative flex w-full items-start gap-2 sm:gap-3 rounded-md px-2.5 py-2 text-left transition-colors duration-200',
          blocked && 'cursor-not-allowed opacity-50',
        )}
      >
        {shortId && (
          <span
            className="sr-only pointer-events-none"
            data-testid={`model-option-${shortId}`}
          />
        )}
        <span
          className={cn(
            'flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] border',
            m.id === 'auto'
              ? 'mt-0.5 border-ink bg-ink'
              : 'border-hairline bg-pure-white text-ink',
          )}
        >
          <ProviderIcon
            provider={m.provider}
            vendor={m.vendor}
            iconKey={m.iconKey}
            size={19}
            inverted={m.id === 'auto'}
          />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] leading-snug font-bold tracking-[-0.015em] text-ink [overflow-wrap:anywhere]">
            {m.displayName}
          </span>
          {m.id === 'auto' && (
            <span className="mt-0.5 block text-[11.5px] leading-[1.3] text-stone">
              Pilih model otomatis sesuai bobot tugas.
            </span>
          )}
          <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] leading-[1.4] text-stone">
            {m.id !== 'auto' && (
              <span
                title={
                  m.intelligenceIndex === null ||
                  m.intelligenceIndex === undefined
                    ? 'Intelligence Index Artificial Analysis belum diisi'
                    : `Intelligence Index Artificial Analysis: ${m.intelligenceIndex}`
                }
              >
                <IntelligenceBars
                  index={m.intelligenceIndex}
                  labelMode="unknown"
                />
              </span>
            )}
            {m.id !== 'auto' && hasVerifiedVision(m) && (
              <span
                className="flex items-center gap-1"
                title="Mendukung input gambar (vision)"
              >
                <HugeiconsIcon icon={ImageIcon} size={12} strokeWidth={1.5} />
                Vision
              </span>
            )}
            {m.id !== 'auto' &&
              (m.capabilityStatus
                ? m.capabilityStatus.reasoning === 'supported'
                : m.capabilities.reasoning) && (
                <span title="Mendukung penalaran mendalam">Reasoning</span>
              )}
            {m.id !== 'auto' &&
              (m.capabilityStatus
                ? m.capabilityStatus.tools === 'supported'
                : m.capabilities.tools) && (
                <span title="Native tool calling">Tools</span>
              )}
            {tierLabel && <span>{tierLabel}</span>}
            {premiumLocked && (
              <span
                data-testid={`model-premium-required-${m.id}`}
                className="font-medium text-coral"
              >
                Perlu paket Pro
              </span>
            )}
            {availability.state !== 'ready' && (
              <span
                data-testid={
                  availability.state === 'inactive'
                    ? `model-disabled-badge-${m.id}`
                    : undefined
                }
              >
                {availability.label}
              </span>
            )}
          </span>
          {availability.reason && (
            <span
              className="mt-0.5 block text-[11.5px] leading-[1.4] text-stone break-words"
              title={availability.reason}
            >
              {availability.reason}
            </span>
          )}
        </span>
        {compareEnabled ? (
          <span
            aria-hidden="true"
            className={cn(
              'mt-0.5 flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-[5px] border transition-colors duration-150',
              isSelected
                ? 'border-accent bg-accent'
                : 'border-hairline-strong bg-pure-white',
            )}
          >
            {isSelected && (
              <HugeiconsIcon
                icon={Tick01Icon}
                size={12}
                strokeWidth={2.25}
                className="text-white"
              />
            )}
          </span>
        ) : (
          isSelected && (
            <HugeiconsIcon
              icon={Tick01Icon}
              size={16}
              strokeWidth={1.75}
              className="mt-0.5 shrink-0 text-notion-blue"
            />
          )
        )}
      </button>
    )
  }

  const selectorTrigger = (
    <button
      type="button"
      data-testid="model-selector-trigger"
      aria-label={
        compareEnabled
          ? `Pilih model, ${compareModelIds.length} dipilih`
          : `Pilih model: ${selected?.displayName ?? 'Auto'}${selectedAvailability && selectedAvailability.state !== 'ready' ? `, ${selectedAvailability.label}` : ''}`
      }
      className="flex h-10 @[31rem]:h-8 max-w-full @[31rem]:max-w-[240px] min-w-0 items-center gap-1 rounded-full border border-hairline bg-pure-white px-2 text-ink transition-all duration-200 hover:bg-ink/5 active:scale-95 @[22rem]:gap-1.5 @[22rem]:px-2.5"
    >
      {compareEnabled && compareModelIds.length > 0 ? (
        <div
          data-testid="compare-stacked-icons"
          className="flex shrink-0 items-center -space-x-1.5"
        >
          {compareModelIds.map((id, index) => {
            const entry = findCatalogEntry(catalog, id)
            const provider = entry?.provider ?? 'zona-router'
            return (
              <span
                key={id}
                data-testid={`stacked-icon-${id}`}
                title={entry?.displayName ?? 'Model AI'}
                style={{ zIndex: index + 1 }}
                className="relative flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border border-pure-white bg-paper text-ink ring-1 ring-hairline"
              >
                <ProviderIcon
                  provider={provider}
                  vendor={entry?.vendor}
                  iconKey={entry?.iconKey}
                  size={12}
                />
              </span>
            )
          })}
        </div>
      ) : (
        <span className="flex h-4 w-4 shrink-0 items-center justify-center text-ink">
          <ProviderIcon
            provider={selected?.provider ?? 'zona-router'}
            vendor={selected?.vendor}
            iconKey={selected?.iconKey}
            size={14}
          />
        </span>
      )}
      {compareEnabled ? (
        <span
          data-testid="compare-trigger-label"
          className="min-w-0 truncate text-[13px] font-medium tracking-[-0.01em]"
        >
          {compareModelIds.length} model dipilih
        </span>
      ) : (
        <span className="min-w-0 truncate text-[13px] font-medium tracking-[-0.01em]">
          {selected?.displayName ??
            (catalog.length === 0 ? 'Memuat...' : 'Auto')}
        </span>
      )}
      <HugeiconsIcon
        icon={ArrowDown01Icon}
        size={13}
        strokeWidth={1.75}
        className="shrink-0 text-stone"
      />
    </button>
  )

  const selectorContent = (
    <>
      <div
        className={cn(
          'flex shrink-0 items-center justify-between gap-2 px-2 py-1',
          mobile && !compareEnabled && hasPremiumAccess(planId) && 'hidden',
        )}
      >
        <span
          className={cn(
            'text-[10px] font-bold tracking-[0.11em] text-stone uppercase',
            mobile && !compareEnabled && 'invisible',
          )}
        >
          {compareEnabled
            ? `PILIH ${COMPARE_MIN_MODELS}-${COMPARE_MAX_MODELS} MODEL`
            : 'PILIH MODEL AI'}
        </span>
        {compareEnabled && (
          <span
            data-testid="compare-counter"
            className={cn(
              'text-xs font-bold',
              isCompareSelectionValid(compareModelIds)
                ? 'text-ink'
                : 'text-coral',
            )}
          >
            {compareModelIds.length}/{COMPARE_MAX_MODELS}
          </span>
        )}
        {!hasPremiumAccess(planId) && (
          <a
            data-testid="model-upgrade-link"
            href="/pricing"
            onClick={() => trackAnalyticsEvent('upgrade_clicked')}
            className="text-[10px] font-semibold text-notion-blue underline underline-offset-2"
          >
            Upgrade
          </a>
        )}
      </div>
      <div className="flex shrink-0 items-center justify-between rounded-md bg-paper px-3 py-2">
        <span className="text-[13px] font-medium text-ink">Bandingkan</span>
        <button
          type="button"
          role="switch"
          aria-label="Bandingkan model"
          aria-checked={compareEnabled}
          data-testid="compare-switch"
          onClick={toggleCompare}
          className={cn(
            'relative h-5 w-9 rounded-full transition-colors duration-200 before:absolute before:-inset-y-2 before:inset-x-0 before:content-[""]',
            compareEnabled ? 'bg-accent' : 'bg-hairline-strong',
          )}
        >
          <span
            className={cn(
              'absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-pure-white transition-transform duration-200',
              compareEnabled ? 'translate-x-4' : 'translate-x-0',
            )}
          />
        </button>
      </div>
      <label className="relative mt-2 block shrink-0">
        <span className="sr-only">Cari model</span>
        <HugeiconsIcon
          icon={Search01Icon}
          size={14}
          strokeWidth={1.75}
          className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-stone"
          aria-hidden="true"
        />
        <input
          type="search"
          data-testid="model-search-input"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Cari model..."
          autoComplete="off"
          spellCheck={false}
          className="w-full rounded-md border border-hairline bg-paper/50 py-1.5 pl-8 pr-2.5 text-[16px] md:text-[12.5px] text-ink outline-none placeholder:text-stone transition-colors duration-150 focus:border-notion-blue focus:bg-pure-white"
        />
      </label>
      <div
        className={cn(
          'mt-2 min-h-0 space-y-2.5 overflow-y-auto overscroll-contain pr-0.5',
          mobile ? 'flex-1' : 'max-h-[min(380px,50dvh)]',
        )}
      >
        {autoModel && (
          <div className="space-y-1">
            {!compareEnabled && (
              <div className="px-2.5 py-0.5 text-[10px] font-bold tracking-[0.08em] text-stone uppercase">
                Smart Router
              </div>
            )}
            {renderModelOption(autoModel)}
          </div>
        )}

        {sortedVendors.map((vendor) => (
          <div
            key={vendor}
            data-testid={`vendor-group-${vendor.toLowerCase().replace(/[^a-z0-9]/g, '-')}`}
            className="space-y-1"
          >
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-hairline/60 bg-pure-white/95 px-2.5 py-1 backdrop-blur-[2px]">
              <span className="text-[10px] font-bold tracking-[0.08em] text-stone uppercase">
                {vendor}
              </span>
              <span className="text-[10px] font-semibold text-stone">
                {groupedModels[vendor].length}
              </span>
            </div>
            <div className="space-y-0.5">
              {groupedModels[vendor].map(renderModelOption)}
            </div>
          </div>
        ))}

        {catalog.length === 0 ? (
          <div className="p-3 text-sm text-stone">Memuat model...</div>
        ) : !autoModel && sortedVendors.length === 0 ? (
          <div
            data-testid="model-search-empty"
            className="py-6 text-center text-xs text-stone"
          >
            Tidak ada model ditemukan.
          </div>
        ) : null}
      </div>
    </>
  )

  return (
    <div className="min-w-0 shrink">
      {mobile ? (
        <Dialog open={open} onOpenChange={handleOpenChange}>
          <DialogTrigger asChild>{selectorTrigger}</DialogTrigger>
          <DialogPortal>
            <DialogOverlay />
            <DialogPrimitive.Content
              className="model-selector-sheet fixed z-50 flex min-h-0 w-full flex-col overflow-hidden rounded-t-xl border border-hairline bg-pure-white p-3"
              aria-describedby={undefined}
              onOpenAutoFocus={(event) => {
                event.preventDefault()
                titleRef.current?.focus()
              }}
            >
              <div className="flex shrink-0 items-center justify-between gap-2">
                <DialogTitle
                  ref={titleRef}
                  tabIndex={-1}
                  className="min-w-0 text-base outline-none"
                >
                  Pilih model AI
                </DialogTitle>
                <button
                  type="button"
                  className="min-h-10 shrink-0 rounded-md bg-accent px-3 text-sm font-medium text-white"
                  onClick={() => handleOpenChange(false)}
                >
                  Selesai
                </button>
              </div>
              {selectorContent}
            </DialogPrimitive.Content>
          </DialogPortal>
        </Dialog>
      ) : (
        <Popover open={open} onOpenChange={handleOpenChange}>
          <PopoverTrigger asChild>{selectorTrigger}</PopoverTrigger>
          <PopoverContent
            side="top"
            align="start"
            sideOffset={8}
            className="w-[min(340px,calc(100vw-1.5rem))] rounded-lg border border-hairline bg-pure-white p-2 shadow-[0_8px_24px_rgba(0,0,0,0.08)]"
          >
            {selectorContent}
          </PopoverContent>
        </Popover>
      )}
      {!compareEnabled &&
        selected &&
        isPremiumModel(selected) &&
        !hasPremiumAccess(planId) && (
          <p
            data-testid="model-selector-premium"
            role="status"
            className="mt-1 px-1 text-[11.5px] leading-snug text-coral break-words"
          >
            Model premium memerlukan paket Pro atau Ultra.
          </p>
        )}
      {!compareEnabled &&
        selectedAvailability &&
        selectedAvailability.state !== 'ready' && (
          <p
            data-testid="model-selector-unavailable"
            role="status"
            className="mt-1 px-1 text-[11.5px] leading-snug text-coral break-words"
          >
            {selectedAvailability.label}. Pilih model lain sebelum mengirim.
            {selectedAvailability.reason
              ? ` ${selectedAvailability.reason}`
              : ''}
          </p>
        )}
    </div>
  )
}
