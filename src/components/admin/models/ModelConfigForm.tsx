import {
  BrainIcon,
  ImageIcon,
  Link01Icon,
  Message01Icon,
} from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import {
  AdminField,
  AdminInput,
  AdminSwitch,
} from '@/components/admin/AdminFormControls'
import { IntelligenceBars } from '@/components/ui/IntelligenceBars'
import {
  type ModelFormErrors,
  type ModelFormState,
  parseModelForm,
} from '@/lib/admin/model-form'
import { ProviderIconPicker } from './ProviderIconPicker'

const CAPABILITY_FIELDS = [
  {
    key: 'vision',
    label: 'Vision',
    icon: ImageIcon,
  },
  {
    key: 'reasoning',
    label: 'Reasoning',
    icon: BrainIcon,
  },
  {
    key: 'text',
    label: 'Text generation',
    icon: Message01Icon,
  },
] as const

export function ModelConfigForm({
  form,
  onChange,
  errors = {},
  disabled = false,
  idPrefix = 'model',
}: {
  form: ModelFormState
  onChange: (next: ModelFormState) => void
  errors?: ModelFormErrors
  disabled?: boolean
  idPrefix?: string
}) {
  const parsed = parseModelForm(form)
  const update = (patch: Partial<ModelFormState>) =>
    onChange({ ...form, ...patch })

  return (
    <div className="space-y-5 text-[13px]">
      <div className="space-y-2">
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
              placeholder="Nama di workspace"
            />
          </AdminField>
          <AdminField
            label="Provider"
            htmlFor={`${idPrefix}-vendor`}
            error={errors.vendor}
          >
            <AdminInput
              id={`${idPrefix}-vendor`}
              data-testid={`${idPrefix}-vendor`}
              value={form.vendor}
              disabled={disabled}
              onChange={(event) => update({ vendor: event.target.value })}
              placeholder="OpenAI"
            />
          </AdminField>
        </div>
        {errors.provider && (
          <p className="text-[12px] text-coral">{errors.provider}</p>
        )}
      </div>

      <section className="space-y-2.5" aria-labelledby={`${idPrefix}-icon`}>
        <h3
          id={`${idPrefix}-icon`}
          className="text-[13px] font-semibold text-admin-text"
        >
          Ikon model
        </h3>
        <ProviderIconPicker
          id={`${idPrefix}-icon-picker`}
          value={form.iconKey}
          disabled={disabled}
          onChange={(iconKey) => update({ iconKey })}
        />
      </section>

      <section
        className="space-y-2.5"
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
            Artificial Analysis
            <HugeiconsIcon
              icon={Link01Icon}
              size={12}
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </a>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <label htmlFor={`${idPrefix}-intelligence-index`} className="sr-only">
            Intelligence Index
          </label>
          <AdminInput
            id={`${idPrefix}-intelligence-index`}
            data-testid={`${idPrefix}-intelligence-index`}
            type="number"
            min={0}
            step="0.01"
            inputMode="decimal"
            value={form.intelligenceIndex}
            disabled={disabled}
            aria-invalid={errors.intelligenceIndex ? true : undefined}
            aria-describedby={
              errors.intelligenceIndex
                ? `${idPrefix}-intelligence-error`
                : undefined
            }
            onChange={(event) =>
              update({ intelligenceIndex: event.target.value })
            }
            placeholder="—"
            className="w-36 shrink-0"
          />
          <div
            data-testid={`${idPrefix}-intelligence-preview`}
            className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] text-admin-muted"
          >
            <IntelligenceBars
              index={parsed.intelligenceIndex}
              labelMode="always"
            />
            {parsed.policy && (
              <>
                <span className="font-medium text-admin-text">
                  {parsed.tierLabel}
                </span>
                <span>{parsed.creditCost} kredit</span>
                <span>{parsed.audience}</span>
              </>
            )}
          </div>
        </div>
        {errors.intelligenceIndex && (
          <p
            id={`${idPrefix}-intelligence-error`}
            className="text-[12px] text-coral"
          >
            {errors.intelligenceIndex}
          </p>
        )}
      </section>

      <section
        className="space-y-2"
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
            Referensi OpenRouter
            <HugeiconsIcon
              icon={Link01Icon}
              size={12}
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </a>
        </div>
        <div className="space-y-0.5">
          {CAPABILITY_FIELDS.map((field) => {
            const status = form.capabilities[field.key]
            const labelId = `${idPrefix}-capability-${field.key}-label`
            return (
              <div
                key={field.key}
                className="flex items-center justify-between gap-4 py-2"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <HugeiconsIcon
                    icon={field.icon}
                    size={16}
                    strokeWidth={1.75}
                    className="shrink-0 text-admin-muted"
                    aria-hidden="true"
                  />
                  <span
                    id={labelId}
                    className="text-[12.5px] font-medium text-admin-text"
                  >
                    {field.label}
                  </span>
                </div>
                <AdminSwitch
                  id={`${idPrefix}-capability-${field.key}`}
                  data-testid={`${idPrefix}-capability-${field.key}`}
                  data-capability-status={status}
                  labelledBy={labelId}
                  checked={status === 'supported'}
                  disabled={disabled}
                  onCheckedChange={(checked) =>
                    update({
                      capabilities: {
                        ...form.capabilities,
                        [field.key]: checked ? 'supported' : 'unsupported',
                      },
                    })
                  }
                />
              </div>
            )
          })}
        </div>
      </section>

      <section
        className="space-y-2"
        aria-labelledby={`${idPrefix}-availability`}
      >
        <div className="flex items-center justify-between gap-4">
          <span
            id={`${idPrefix}-availability`}
            className="text-[13px] font-semibold text-admin-text"
          >
            Aktifkan model
          </span>
          <AdminSwitch
            id={`${idPrefix}-is-active-switch`}
            data-testid={`${idPrefix}-is-active`}
            labelledBy={`${idPrefix}-availability`}
            checked={form.isActive}
            disabled={disabled}
            onCheckedChange={(isActive) => update({ isActive })}
          />
        </div>
        {form.isActive && parsed.activationBlockers.length > 0 && (
          <p
            role="alert"
            data-testid={`${idPrefix}-activation-blockers`}
            className="text-[12px] leading-snug text-coral"
          >
            Model belum dapat diaktifkan: {parsed.activationBlockers.join(' ')}
          </p>
        )}
      </section>
    </div>
  )
}
