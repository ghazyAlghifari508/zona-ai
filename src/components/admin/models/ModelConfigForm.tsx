import { Link01Icon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import {
  AdminField,
  AdminInput,
  AdminSelect,
  AdminTextarea,
} from '@/components/admin/AdminFormControls'
import { IntelligenceBars } from '@/components/ui/IntelligenceBars'
import { NativeSelectOption } from '@/components/ui/native-select'
import {
  classificationPreview,
  type ModelFormErrors,
  type ModelFormState,
  parseModelForm,
} from '@/lib/admin/model-form'
import {
  ACCESS_MODES,
  accessModeLabel,
} from '@/lib/models/access-classification'
import type { CapabilityStatus } from '@/lib/models/capabilities'
import { PROVIDER_ICON_REGISTRY } from '@/lib/models/provider-icons'
import { cn } from '@/lib/utils'
import { ProviderIconPicker } from './ProviderIconPicker'

const CAPABILITY_FIELDS: ReadonlyArray<{
  key: 'text' | 'vision' | 'reasoning' | 'tools' | 'structuredOutput'
  label: string
  description: string
}> = [
  {
    key: 'vision',
    label: 'Vision',
    description: 'Mendukung input gambar (Vision)',
  },
  {
    key: 'reasoning',
    label: 'Reasoning',
    description: 'Mendukung penalaran mendalam',
  },
  {
    key: 'tools',
    label: 'Native tool calling',
    description: 'Memanggil alat native melalui gateway',
  },
  {
    key: 'structuredOutput',
    label: 'Structured output',
    description: 'Mendukung keluaran terstruktur (JSON)',
  },
  {
    key: 'text',
    label: 'Text generation',
    description: 'Menghasilkan jawaban teks',
  },
]

const CAPABILITY_STATUS_LABELS: Record<CapabilityStatus, string> = {
  supported: 'Didukung',
  unsupported: 'Tidak didukung',
  unknown: 'Belum diketahui',
}

export function ModelConfigForm({
  form,
  onChange,
  errors = {},
  upstreamModelId,
  mode,
  disabled = false,
  idPrefix = 'model',
}: {
  form: ModelFormState
  onChange: (next: ModelFormState) => void
  errors?: ModelFormErrors
  upstreamModelId: string
  mode: 'add' | 'edit'
  disabled?: boolean
  idPrefix?: string
}) {
  const parsed = parseModelForm(form)
  const classification = classificationPreview(parsed)
  const update = (patch: Partial<ModelFormState>) =>
    onChange({ ...form, ...patch })
  const selectedIcon = PROVIDER_ICON_REGISTRY.find(
    (definition) => definition.key === form.iconKey,
  )

  return (
    <div className="space-y-6 text-[13px]">
      <section className="space-y-3" aria-labelledby={`${idPrefix}-identity`}>
        <h3
          id={`${idPrefix}-identity`}
          className="text-[13px] font-semibold text-admin-text"
        >
          Identitas model
        </h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <AdminField
            label="Nama model"
            htmlFor={`${idPrefix}-display-name`}
            error={errors.displayName}
          >
            <AdminInput
              id={`${idPrefix}-display-name`}
              data-testid={`${idPrefix}-display-name`}
              value={form.displayName}
              disabled={disabled}
              onChange={(event) => update({ displayName: event.target.value })}
              placeholder="Nama yang tampil di workspace"
            />
          </AdminField>
          <AdminField
            label="Provider atau pengembang"
            htmlFor={`${idPrefix}-vendor`}
            error={errors.vendor}
          >
            <AdminInput
              id={`${idPrefix}-vendor`}
              data-testid={`${idPrefix}-vendor`}
              value={form.vendor}
              disabled={disabled}
              onChange={(event) => update({ vendor: event.target.value })}
              placeholder="Contoh: OpenAI, xAI"
            />
          </AdminField>
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium text-admin-text">
            ID upstream
          </span>
          <div className="flex items-center gap-2 overflow-hidden rounded-md border border-admin-border bg-admin-sidebar px-3 py-2">
            <span
              className="truncate font-mono text-[12px] text-admin-muted"
              title={upstreamModelId}
              data-testid={`${idPrefix}-upstream-id`}
            >
              {upstreamModelId}
            </span>
          </div>
          <p className="text-[11.5px] leading-snug text-admin-muted">
            ID upstream disimpan persis seperti katalog 9Router. Provider
            gateway: {form.provider || '—'}.
            {mode === 'edit'
              ? ' ID ini tidak dapat diubah dari form edit.'
              : ''}
          </p>
          {errors.provider && (
            <p className="text-[12px] text-coral">{errors.provider}</p>
          )}
        </div>

        <AdminField
          label="Deskripsi (opsional)"
          htmlFor={`${idPrefix}-description`}
        >
          <AdminTextarea
            id={`${idPrefix}-description`}
            data-testid={`${idPrefix}-description`}
            value={form.description}
            disabled={disabled}
            onChange={(event) => update({ description: event.target.value })}
            rows={2}
            placeholder="Ringkasan singkat karakteristik model"
          />
        </AdminField>
      </section>

      <div className="h-px bg-admin-border" />

      <section className="space-y-2.5" aria-labelledby={`${idPrefix}-icon`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3
            id={`${idPrefix}-icon`}
            className="text-[13px] font-semibold text-admin-text"
          >
            Ikon provider
          </h3>
          {selectedIcon && (
            <span className="text-[11.5px] text-admin-muted">
              Terpilih: {selectedIcon.label}
            </span>
          )}
        </div>
        <ProviderIconPicker
          id={`${idPrefix}-icon-picker`}
          value={form.iconKey}
          disabled={disabled}
          onChange={(iconKey) => update({ iconKey })}
        />
      </section>

      <div className="h-px bg-admin-border" />

      <section
        className="space-y-3"
        aria-labelledby={`${idPrefix}-intelligence`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3
            id={`${idPrefix}-intelligence`}
            className="text-[13px] font-semibold text-admin-text"
          >
            Intelligence Index
          </h3>
          <a
            href="https://artificialanalysis.ai/models"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-[11.5px] font-medium text-admin-muted underline underline-offset-2 hover:text-admin-text"
          >
            Intelligence Index Artificial Analysis
            <HugeiconsIcon
              icon={Link01Icon}
              size={12}
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </a>
        </div>
        <AdminField
          label="Intelligence Index"
          htmlFor={`${idPrefix}-intelligence-index`}
          error={errors.intelligenceIndex}
          hint="Diisi manual dari Artificial Analysis. Kosongkan jika belum dinilai; nilai 0 tetap dihitung sebagai skor nol."
        >
          <AdminInput
            id={`${idPrefix}-intelligence-index`}
            data-testid={`${idPrefix}-intelligence-index`}
            type="number"
            min={0}
            step="0.01"
            inputMode="decimal"
            value={form.intelligenceIndex}
            disabled={disabled}
            onChange={(event) =>
              update({ intelligenceIndex: event.target.value })
            }
            placeholder="Belum diisi"
            className="max-w-56"
          />
        </AdminField>
        <div
          data-testid={`${idPrefix}-intelligence-preview`}
          className="flex items-center gap-2 rounded-md border border-admin-border bg-admin-sidebar px-3 py-2"
        >
          <span className="text-[11.5px] text-admin-muted">Pratinjau:</span>
          <IntelligenceBars
            index={parsed.intelligenceIndex}
            labelMode="always"
          />
        </div>

        <details className="rounded-md border border-admin-border bg-admin-surface px-3 py-2">
          <summary className="cursor-pointer text-[12px] font-medium text-admin-muted hover:text-admin-text">
            Metadata benchmark (opsional)
          </summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <AdminField
              label="URL sumber benchmark"
              htmlFor={`${idPrefix}-benchmark-url`}
              error={errors.benchmarkSourceUrl}
              className="sm:col-span-2"
            >
              <AdminInput
                id={`${idPrefix}-benchmark-url`}
                data-testid={`${idPrefix}-benchmark-url`}
                value={form.benchmarkSourceUrl}
                disabled={disabled}
                onChange={(event) =>
                  update({ benchmarkSourceUrl: event.target.value })
                }
                placeholder="https://..."
              />
            </AdminField>
            <AdminField
              label="Versi benchmark"
              htmlFor={`${idPrefix}-benchmark-version`}
              error={errors.benchmarkVersion}
            >
              <AdminInput
                id={`${idPrefix}-benchmark-version`}
                value={form.benchmarkVersion}
                disabled={disabled}
                onChange={(event) =>
                  update({ benchmarkVersion: event.target.value })
                }
                placeholder="Opsional"
              />
            </AdminField>
            <AdminField
              label="Tanggal verifikasi"
              htmlFor={`${idPrefix}-benchmark-date`}
              error={errors.benchmarkVerifiedAt}
            >
              <AdminInput
                id={`${idPrefix}-benchmark-date`}
                type="date"
                value={form.benchmarkVerifiedAt}
                disabled={disabled}
                onChange={(event) =>
                  update({ benchmarkVerifiedAt: event.target.value })
                }
              />
            </AdminField>
          </div>
        </details>
      </section>

      <div className="h-px bg-admin-border" />

      <section
        className="space-y-2.5"
        aria-labelledby={`${idPrefix}-capabilities`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3
            id={`${idPrefix}-capabilities`}
            className="text-[13px] font-semibold text-admin-text"
          >
            Kapabilitas model
          </h3>
          <a
            href="https://openrouter.ai/models"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-[11.5px] font-medium text-admin-muted underline underline-offset-2 hover:text-admin-text"
          >
            Referensi spesifikasi OpenRouter
            <HugeiconsIcon
              icon={Link01Icon}
              size={12}
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </a>
        </div>
        <p className="text-[11.5px] leading-snug text-admin-muted">
          Metadata konfigurasi administrator, bukan hasil verifikasi runtime
          otomatis.
        </p>
        <div className="divide-y divide-admin-border rounded-md border border-admin-border bg-admin-surface">
          {CAPABILITY_FIELDS.map((field) => (
            <div
              key={field.key}
              className="flex flex-col gap-1.5 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
            >
              <div className="min-w-0">
                <label
                  htmlFor={`${idPrefix}-capability-${field.key}`}
                  className="block text-[12.5px] font-medium text-admin-text"
                >
                  {field.label}
                </label>
                <p className="text-[11.5px] leading-snug text-admin-muted">
                  {field.description}
                </p>
              </div>
              <div className="w-full shrink-0 sm:w-40">
                <AdminSelect
                  id={`${idPrefix}-capability-${field.key}`}
                  data-testid={`${idPrefix}-capability-${field.key}`}
                  aria-label={field.label}
                  value={form.capabilities[field.key]}
                  disabled={disabled}
                  onChange={(event) =>
                    update({
                      capabilities: {
                        ...form.capabilities,
                        [field.key]: event.target.value as CapabilityStatus,
                      },
                    })
                  }
                  className="w-full"
                >
                  {Object.entries(CAPABILITY_STATUS_LABELS).map(
                    ([value, label]) => (
                      <NativeSelectOption key={value} value={value}>
                        {label}
                      </NativeSelectOption>
                    ),
                  )}
                </AdminSelect>
              </div>
            </div>
          ))}
        </div>
      </section>

      <div className="h-px bg-admin-border" />

      <fieldset className="space-y-2.5" aria-labelledby={`${idPrefix}-access`}>
        <legend
          id={`${idPrefix}-access`}
          className="text-[13px] font-semibold text-admin-text"
        >
          Klasifikasi akses
        </legend>
        <div className="space-y-1.5">
          {ACCESS_MODES.map((modeOption) => (
            <label
              key={modeOption}
              htmlFor={`${idPrefix}-access-${modeOption}`}
              className="flex cursor-pointer items-start gap-2.5 rounded-md px-2 py-1.5 text-[12.5px] text-admin-text hover:bg-admin-nav-active"
            >
              <input
                id={`${idPrefix}-access-${modeOption}`}
                data-testid={`${idPrefix}-access-${modeOption}`}
                type="radio"
                name={`${idPrefix}-access-mode`}
                value={modeOption}
                checked={form.accessMode === modeOption}
                disabled={disabled}
                onChange={() => update({ accessMode: modeOption })}
                className="mt-0.5 h-3.5 w-3.5 accent-admin-text"
              />
              <span>
                <span className="block">{accessModeLabel(modeOption)}</span>
                {modeOption === 'auto' && (
                  <span className="block text-[11.5px] leading-snug text-admin-muted">
                    Index di atas 40 menjadi Premium; 40 atau kurang menjadi
                    Standard.
                  </span>
                )}
              </span>
            </label>
          ))}
        </div>
        <p
          data-testid={`${idPrefix}-classification-preview`}
          className={cn(
            'rounded-md border px-3 py-2 text-[12px] leading-snug',
            classification.accessClass === null
              ? 'border-marigold/40 bg-marigold/10 text-graphite'
              : 'border-admin-border bg-admin-sidebar text-admin-text',
          )}
        >
          {classification.summary}
        </p>
      </fieldset>

      <div className="h-px bg-admin-border" />

      <section
        className="space-y-3"
        aria-labelledby={`${idPrefix}-availability`}
      >
        <h3
          id={`${idPrefix}-availability`}
          className="text-[13px] font-semibold text-admin-text"
        >
          Ketersediaan model
        </h3>
        <label className="flex cursor-pointer items-start gap-2.5">
          <input
            type="checkbox"
            data-testid={`${idPrefix}-is-active`}
            checked={form.isActive}
            disabled={disabled}
            onChange={(event) => update({ isActive: event.target.checked })}
            className="mt-0.5 h-4 w-4 accent-admin-text"
          />
          <span className="min-w-0">
            <span className="block text-[12.5px] font-medium text-admin-text">
              Aktifkan model setelah disimpan
            </span>
            <span className="block text-[11.5px] leading-snug text-admin-muted">
              Jika dimatikan, model tetap tersimpan tetapi belum dapat dipilih
              pengguna.
            </span>
          </span>
        </label>
        {form.isActive && parsed.activationBlockers.length > 0 && (
          <p
            role="alert"
            data-testid={`${idPrefix}-activation-blockers`}
            className="rounded-md border border-coral/30 bg-danger-soft px-3 py-2 text-[12px] leading-snug text-coral"
          >
            Model belum dapat diaktifkan: {parsed.activationBlockers.join(' ')}
          </p>
        )}
        <AdminField
          label="Biaya kredit per permintaan"
          htmlFor={`${idPrefix}-credit-cost`}
          error={errors.creditCost}
          hint="Diisi manual; tidak diturunkan otomatis dari Intelligence Index."
        >
          <AdminInput
            id={`${idPrefix}-credit-cost`}
            data-testid={`${idPrefix}-credit-cost`}
            type="number"
            min={0}
            step={1}
            value={form.creditCost}
            disabled={disabled}
            onChange={(event) => update({ creditCost: event.target.value })}
            className="max-w-40"
          />
        </AdminField>
      </section>
    </div>
  )
}
