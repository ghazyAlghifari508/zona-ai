import { ProviderIcon } from '@/components/ui/ProviderIcons'
import type { EntitlementModel } from '@/lib/pricing/entitlement'
import { buildPremiumShowcase } from '@/lib/pricing/entitlement'

export function PremiumModelShowcase({
  models,
  tone = 'default',
}: {
  models: readonly EntitlementModel[]
  tone?: 'default' | 'muted'
}) {
  const showcase = buildPremiumShowcase(models, { featuredCount: 3 })
  if (showcase.total === 0) return null

  const remaining = showcase.total - showcase.featured.length
  const muted = tone === 'muted'

  return (
    <div data-testid="premium-model-showcase">
      <p
        className={
          muted
            ? 'text-[12.5px] leading-snug text-graphite'
            : 'text-[12.5px] leading-snug font-medium text-ink'
        }
      >
        {muted ? 'Model premium tidak termasuk' : 'Akses semua model premium'}
      </p>
      {!muted && (
        <>
          <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
            {showcase.groups.map((group) => (
              <span
                key={group.vendor}
                title={group.vendor}
                className="flex h-5 items-center gap-1 text-ink"
              >
                <ProviderIcon
                  provider={group.provider}
                  vendor={group.vendor}
                  size={15}
                />
                <span className="text-[11px] leading-none text-graphite">
                  {group.vendor}
                </span>
              </span>
            ))}
          </div>
          <p className="mt-2 text-[12px] leading-snug text-graphite">
            {showcase.featured.join(', ')}
            {remaining > 0 ? ` +${remaining} model lain` : ''}
          </p>
          {remaining > 0 && (
            <details className="mt-1.5">
              <summary className="cursor-pointer text-[12px] text-notion-blue marker:content-none">
                Lihat semua model premium
              </summary>
              <ul className="mt-1.5 space-y-1">
                {showcase.names.map((name) => (
                  <li
                    key={name}
                    className="text-[12px] leading-snug text-graphite"
                  >
                    {name}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </div>
  )
}
