import { Search01Icon, Tick01Icon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { useState } from 'react'
import { ProviderIcon } from '@/components/ui/ProviderIcons'
import {
  PROVIDER_ICON_REGISTRY,
  type ProviderIconKey,
} from '@/lib/models/provider-icons'
import { cn } from '@/lib/utils'

export function ProviderIconPicker({
  value,
  onChange,
  disabled = false,
  id = 'provider-icon-picker',
}: {
  value: ProviderIconKey | null
  onChange: (key: ProviderIconKey | null) => void
  disabled?: boolean
  id?: string
}) {
  const [query, setQuery] = useState('')
  const normalized = query.trim().toLowerCase()
  const filtered = PROVIDER_ICON_REGISTRY.filter((definition) => {
    if (!normalized) return true
    return (
      definition.label.toLowerCase().includes(normalized) ||
      definition.key.includes(normalized) ||
      definition.aliases.some((alias) => alias.includes(normalized))
    )
  })
  const selected = PROVIDER_ICON_REGISTRY.find(
    (definition) => definition.key === value,
  )

  return (
    <div className="space-y-2.5" data-testid={id}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2 text-[12.5px] text-admin-text">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-admin-border bg-admin-surface">
            <ProviderIcon
              provider={selected?.key ?? 'neutral'}
              iconKey={value}
              size={17}
            />
          </span>
          <span className="truncate">
            {selected ? selected.label : 'Tanpa ikon khusus (netral)'}
          </span>
        </div>
        <span className="shrink-0 text-[11.5px] text-admin-muted">
          Ikon resmi
        </span>
      </div>

      <div className="relative">
        <HugeiconsIcon
          icon={Search01Icon}
          size={14}
          strokeWidth={1.75}
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-admin-muted"
        />
        <input
          id={`${id}-search`}
          type="search"
          value={query}
          disabled={disabled}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Cari ikon provider atau keluarga model..."
          aria-label="Cari ikon provider"
          className="h-8 w-full rounded-md border border-admin-border bg-admin-surface pr-2.5 pl-8 text-[12.5px] text-admin-text placeholder:text-admin-muted focus:border-admin-text/40 focus:outline-none disabled:opacity-50"
        />
      </div>

      <fieldset className="grid max-h-56 grid-cols-2 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-3 md:grid-cols-4">
        <legend className="sr-only">Pilihan ikon provider</legend>
        {filtered.map((definition) => {
          const active = value === definition.key
          return (
            <button
              key={definition.key}
              type="button"
              aria-pressed={active}
              disabled={disabled}
              onClick={() => onChange(definition.key)}
              className={cn(
                'flex min-w-0 items-center gap-2 rounded-md border px-2 py-1.5 text-left text-[12px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-admin-text/30 disabled:cursor-not-allowed disabled:opacity-50',
                active
                  ? 'border-admin-text/25 bg-admin-nav-active text-admin-text'
                  : 'border-admin-border bg-admin-surface text-admin-muted hover:bg-admin-nav-active hover:text-admin-text',
              )}
            >
              <span className="flex h-5 w-5 shrink-0 items-center justify-center">
                <ProviderIcon
                  provider={definition.key}
                  iconKey={definition.key}
                  size={18}
                />
              </span>
              <span className="min-w-0 flex-1 truncate">
                {definition.label}
              </span>
              {active && (
                <HugeiconsIcon
                  icon={Tick01Icon}
                  size={12}
                  strokeWidth={2}
                  aria-hidden="true"
                  className="shrink-0 text-admin-text"
                />
              )}
            </button>
          )
        })}
        {!normalized && (
          <button
            type="button"
            aria-pressed={value === null}
            disabled={disabled}
            onClick={() => onChange(null)}
            className={cn(
              'flex min-w-0 items-center gap-2 rounded-md border px-2 py-1.5 text-left text-[12px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-admin-text/30 disabled:cursor-not-allowed disabled:opacity-50',
              value === null
                ? 'border-admin-text/25 bg-admin-nav-active text-admin-text'
                : 'border-admin-border bg-admin-surface text-admin-muted hover:bg-admin-nav-active hover:text-admin-text',
            )}
          >
            <span className="flex h-5 w-5 shrink-0 items-center justify-center">
              <ProviderIcon provider="neutral" size={16} />
            </span>
            <span className="min-w-0 flex-1 truncate">Netral</span>
          </button>
        )}
      </fieldset>
      {filtered.length === 0 && (
        <p className="text-[12px] text-admin-muted">
          Tidak ada ikon yang cocok dengan pencarian.
        </p>
      )}
      <p className="text-[11.5px] leading-snug text-admin-muted">
        Pilih ikon resmi dari daftar terpercaya ZonaLLM. Jika ikon resmi belum
        tersedia, gunakan opsi netral; jangan menambahkan URL gambar atau SVG
        eksternal.
      </p>
    </div>
  )
}
