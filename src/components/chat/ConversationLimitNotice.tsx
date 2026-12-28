import type { ConversationLimitState } from '@/lib/pricing/conversation-limits'

const FOCUS_RING_CLASS =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-notion-blue/35 focus-visible:ring-offset-2 focus-visible:ring-offset-pure-white'

export function ConversationLimitNotice({
  state,
  onNewChat,
  onViewPlans,
}: {
  state: ConversationLimitState
  onNewChat: () => void
  onViewPlans: () => void
}) {
  if (state.status === 'normal') return null

  if (state.status === 'approaching') {
    return (
      <div
        role="status"
        data-testid="conversation-limit-warning"
        className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-md bg-pure-white/95 px-2.5 py-1 text-[12px] leading-snug text-graphite"
      >
        <span>{state.remaining} pesan tersisa dalam percakapan ini.</span>
        <button
          type="button"
          data-testid="conversation-limit-new-chat"
          onClick={onNewChat}
          className={`shrink-0 rounded-sm font-medium text-ink/80 transition-colors duration-200 hover:text-ink hover:underline underline-offset-2 ${FOCUS_RING_CLASS}`}
        >
          Chat baru
        </button>
      </div>
    )
  }

  return (
    <div
      role="status"
      data-testid="conversation-limit-reached"
      className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 rounded-xl border border-hairline bg-pure-white px-4 py-3"
    >
      <div className="min-w-0">
        <p className="text-[13px] font-medium leading-snug text-ink">
          Percakapan ini telah mencapai batas.
        </p>
        <p className="mt-0.5 text-[12px] leading-snug text-graphite">
          {state.canUpgrade
            ? 'Mulai chat baru atau upgrade untuk percakapan yang lebih panjang.'
            : 'Mulai chat baru untuk melanjutkan percakapan.'}
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <button
          type="button"
          data-testid="conversation-limit-new-chat"
          onClick={onNewChat}
          className={`flex h-8 items-center justify-center rounded-lg bg-accent px-3 text-[12.5px] font-medium text-white transition-colors duration-200 hover:bg-accent-hover ${FOCUS_RING_CLASS}`}
        >
          Chat baru
        </button>
        {state.canUpgrade && (
          <button
            type="button"
            data-testid="conversation-limit-view-plans"
            onClick={onViewPlans}
            className={`flex h-8 items-center justify-center rounded-lg border border-hairline bg-pure-white px-3 text-[12.5px] font-medium text-ink transition-colors duration-200 hover:bg-ink/5 ${FOCUS_RING_CLASS}`}
          >
            Lihat paket
          </button>
        )}
      </div>
    </div>
  )
}
