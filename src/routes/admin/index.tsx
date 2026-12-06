import { ArrowRight01Icon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { createFileRoute, Link } from '@tanstack/react-router'
import { AdminActivityChart } from '../../components/admin/AdminActivityChart'
import { AdminPageHeader } from '../../components/admin/AdminPageHeader'
import { AdminRecentActivity } from '../../components/admin/AdminRecentActivity'
import {
  deriveAvailableModelCount,
  sumCreditsUsed,
} from '../../lib/admin/dashboard-metrics'
import { formatAdminNumber } from '../../lib/admin/format'
import {
  ADMIN_ACTIVITY_PAGE_SIZE,
  ADMIN_MODEL_PAGE_SIZES,
} from '../../lib/utils/constants'
import type { ListAuditLogsResponse } from '../../server/core/admin-audit'
import type { AdminDashboardMetrics } from '../../server/core/admin-dashboard'
import { listAuditLogsFn } from '../../server/functions/admin-audit'
import { getAdminDashboardMetricsFn } from '../../server/functions/admin-dashboard'
import { getAdminModelsFn } from '../../server/functions/admin-models'

export const Route = createFileRoute('/admin/')({
  staleTime: 30_000,
  loader: async () => {
    const [data, audit, catalog] = await Promise.all([
      getAdminDashboardMetricsFn(),
      listAuditLogsFn({
        data: { page: 1, limit: ADMIN_ACTIVITY_PAGE_SIZE },
      }),
      getAdminModelsFn({
        data: { page: 1, pageSize: ADMIN_MODEL_PAGE_SIZES[0] },
      }),
    ])
    return { data, audit, catalogModelCount: catalog.pagination.total }
  },
  component: AdminDashboardPage,
})

interface AdminDashboardOverviewProps {
  data: AdminDashboardMetrics
  initialAudit: ListAuditLogsResponse
  catalogModelCount: number
}

export function AdminDashboardOverview({
  data,
  initialAudit,
  catalogModelCount,
}: AdminDashboardOverviewProps) {
  const availableModelCount = deriveAvailableModelCount(
    catalogModelCount,
    data.disabledModelsCount,
  )
  const creditsUsed = sumCreditsUsed(data.chartData)

  const primaryMetrics = [
    {
      id: 'total-users',
      testId: 'admin-metric-total-users',
      label: 'Total pengguna',
      value: formatAdminNumber(data.totalUsers),
      caption: undefined,
    },
    {
      id: 'available-models',
      testId: 'admin-metric-available-models',
      label: 'Model tersedia',
      value: formatAdminNumber(availableModelCount),
      caption: `${formatAdminNumber(data.disabledModelsCount)} nonaktif`,
    },
    {
      id: 'credits-used',
      testId: 'admin-metric-credits-used',
      label: 'Kredit digunakan',
      value: formatAdminNumber(creditsUsed),
      caption: '30 hari terakhir',
    },
    {
      id: 'new-feedback',
      testId: 'admin-metric-new-feedback',
      label: 'Feedback baru',
      value: formatAdminNumber(data.newFeedbackCount),
      caption: 'Belum ditinjau',
    },
  ]

  return (
    <div className="space-y-8">
      <AdminPageHeader title="Ringkasan" />

      <section className="space-y-4">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-5 border-y border-admin-border py-5 md:grid-cols-4">
          {primaryMetrics.map((metric) => (
            <div
              key={metric.id}
              data-testid={metric.testId}
              className="min-w-0"
            >
              <dt className="text-[13px] text-admin-muted">{metric.label}</dt>
              <dd className="mt-1 text-[26px] leading-none font-semibold tracking-tight text-admin-text tabular-nums">
                {metric.value}
              </dd>
              {metric.caption ? (
                <p className="mt-1.5 text-[12px] text-admin-muted">
                  {metric.caption}
                </p>
              ) : null}
            </div>
          ))}
        </dl>

        <dl className="flex flex-wrap gap-x-6 gap-y-1.5 text-[13px]">
          <div className="flex items-baseline gap-1.5">
            <dt className="text-admin-muted">Saldo kredit pengguna</dt>
            <dd
              data-testid="admin-metric-total-credits"
              className="font-medium text-admin-text tabular-nums"
            >
              {formatAdminNumber(data.totalCreditsInCirculation)}
            </dd>
          </div>
          <div className="flex items-baseline gap-1.5">
            <dt className="text-admin-muted">Akun diblokir</dt>
            <dd
              data-testid="admin-metric-banned-users"
              className="font-medium text-admin-text tabular-nums"
            >
              {formatAdminNumber(data.bannedUsers)}
            </dd>
          </div>
        </dl>
      </section>

      <AdminActivityChart data={data.chartData ?? []} />

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-[15px] font-semibold text-admin-text">
            Aktivitas terbaru
          </h2>
          <Link
            to="/admin/audit-log"
            className="inline-flex items-center gap-1 text-[13px] font-medium text-admin-accent hover:underline"
          >
            <span>Lihat semua</span>
            <HugeiconsIcon
              icon={ArrowRight01Icon}
              size={14}
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </Link>
        </div>
        <AdminRecentActivity initialAudit={initialAudit} />
      </section>
    </div>
  )
}

function AdminDashboardPage() {
  const { data, audit, catalogModelCount } = Route.useLoaderData()
  return (
    <AdminDashboardOverview
      data={data}
      initialAudit={audit}
      catalogModelCount={catalogModelCount}
    />
  )
}
