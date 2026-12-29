import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { ProviderIcon } from '@/components/ui/ProviderIcons'
import type { EntitlementModel } from '@/lib/pricing/entitlement'
import { buildPremiumShowcase } from '@/lib/pricing/entitlement'

export function PremiumModelShowcase({
  models,
}: {
  models: readonly EntitlementModel[]
}) {
  const showcase = buildPremiumShowcase(models, { featuredCount: 3 })
  if (showcase.total === 0) return null

  const remaining = showcase.total - showcase.featured.length
  const fullCatalog = showcase.groups.flatMap((group) =>
    group.models.map((model) => ({
      id: model.id,
      displayName: model.displayName,
      vendor: group.vendor,
      provider: group.provider,
      iconKey: model.iconKey ?? group.iconKey ?? null,
    })),
  )

  return (
    <div data-testid="premium-model-showcase">
      <p className="text-[12.5px] leading-snug font-medium text-ink">
        Akses {showcase.total} model premium
      </p>
      <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
        {showcase.groups.map((group) => (
          <span
            key={group.vendor}
            title={group.vendor}
            className="inline-flex h-5 items-center gap-1.5 text-ink"
          >
            <ProviderIcon
              provider={group.provider}
              vendor={group.vendor}
              iconKey={group.iconKey}
              size={15}
            />
            <span className="text-[11.5px] leading-none text-graphite">
              {group.vendor}
            </span>
          </span>
        ))}
      </div>
      <p className="mt-2 text-[12px] leading-snug text-graphite">
        {showcase.featured.join(', ')}
        {remaining > 0 ? ` +${remaining} model lain` : ''}
      </p>
      <Dialog>
        <DialogTrigger asChild>
          <button
            type="button"
            data-testid="premium-models-trigger"
            className="mt-2 inline-flex items-center rounded-md px-0.5 py-0.5 text-[12px] font-medium text-notion-blue transition-colors duration-200 hover:underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-notion-blue/35 focus-visible:ring-offset-2 focus-visible:ring-offset-pure-white"
          >
            Lihat semua model premium
          </button>
        </DialogTrigger>
        <DialogContent
          data-testid="premium-models-dialog"
          className="w-[calc(100vw-2rem)] max-w-md max-h-[80vh] overflow-y-auto p-5 sm:p-6"
        >
          <DialogHeader className="text-left pr-6">
            <DialogTitle className="text-[17px] font-semibold tracking-[-0.011em]">
              Model premium
            </DialogTitle>
            <DialogDescription className="text-[13px] text-graphite">
              {showcase.total} model aktif yang termasuk dalam paket Pro dan
              Ultra.
            </DialogDescription>
          </DialogHeader>
          <ul className="divide-y divide-hairline">
            {fullCatalog.map((model) => (
              <li
                key={model.id}
                data-testid="premium-model-item"
                className="flex items-center justify-between gap-3 py-2.5"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center text-ink">
                    <ProviderIcon
                      provider={model.provider}
                      vendor={model.vendor}
                      iconKey={model.iconKey}
                      size={18}
                    />
                  </span>
                  <span className="truncate text-[13.5px] font-medium text-ink">
                    {model.displayName}
                  </span>
                </span>
                <span className="shrink-0 text-[12px] text-stone">
                  {model.vendor}
                </span>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    </div>
  )
}
