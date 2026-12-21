import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { AdminNotice } from '../../components/admin/AdminNotice'
import { AdminPageHeader } from '../../components/admin/AdminPageHeader'
import { AdminTableState } from '../../components/admin/AdminTableState'
import {
  AdminSearchField,
  AdminToolbar,
} from '../../components/admin/AdminToolbar'
import { TablePagination } from '../../components/admin/TablePagination'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../components/ui/table'
import { formatAdminDateTime, formatAdminNumber } from '../../lib/admin/format'
import {
  CREDIT_PACKAGE_LABELS,
  creditPackageOf,
  formatPrice,
  getPlanById,
  isBillingPeriod,
  isPlanId,
} from '../../lib/pricing/plans'
import type { AdminPaymentItem } from '../../server/core/admin-payments'
import { listAdminPaymentsFn } from '../../server/functions/admin-payments'

export const Route = createFileRoute('/admin/payments')({
  staleTime: 30_000,
  loader: async () => listAdminPaymentsFn({ data: { page: 1, limit: 20 } }),
  component: AdminPaymentsPage,
})

const COLUMN_COUNT = 6

function planLabel(planId: string): string {
  return isPlanId(planId) ? getPlanById(planId).name : planId
}

function packageLabel(billingPeriod: string): string {
  return CREDIT_PACKAGE_LABELS[
    creditPackageOf(isBillingPeriod(billingPeriod) ? billingPeriod : 'monthly')
  ]
}

function statusLabel(status: string): string {
  if (status === 'paid') return 'Dibayar'
  if (status === 'pending' || status === 'creating') return 'Menunggu'
  if (status === 'failed') return 'Gagal'
  if (status === 'cancelled') return 'Dibatalkan'
  if (status === 'expired') return 'Kedaluwarsa'
  return status
}

function AdminPaymentsPage() {
  const initial = Route.useLoaderData()
  const [data, setData] = useState(initial)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function fetchPage(targetPage: number, targetSearch: string) {
    setIsLoading(true)
    setError(null)
    try {
      setData(
        await listAdminPaymentsFn({
          data: {
            page: targetPage,
            limit: data.limit,
            search: targetSearch.trim() ? targetSearch.trim() : null,
          },
        }),
      )
    } catch {
      setError('Data pembayaran tidak dapat dimuat. Silakan coba lagi.')
    } finally {
      setIsLoading(false)
    }
  }

  const totalPages = Math.max(1, Math.ceil(data.total / data.limit))

  function renderBody() {
    if (data.payments.length === 0) {
      return (
        <AdminTableState
          colSpan={COLUMN_COUNT}
          title={
            search.trim() !== ''
              ? 'Tidak ada pembayaran yang cocok'
              : 'Belum ada pembayaran'
          }
        />
      )
    }
    return data.payments.map((payment: AdminPaymentItem) => (
      <TableRow key={payment.orderId}>
        <TableCell className="whitespace-nowrap text-[12px] text-admin-muted tabular-nums">
          {formatAdminDateTime(payment.createdAt)}
        </TableCell>
        <TableCell className="text-admin-text">{payment.userEmail}</TableCell>
        <TableCell className="whitespace-nowrap text-admin-text">
          {planLabel(payment.planId)}
          <span className="ml-1.5 text-[12px] text-admin-muted">
            {packageLabel(payment.billingPeriod)}
          </span>
        </TableCell>
        <TableCell className="whitespace-nowrap text-right tabular-nums text-admin-text">
          {formatPrice(payment.amountIdr)}
        </TableCell>
        <TableCell className="whitespace-nowrap text-right tabular-nums text-admin-text">
          {formatAdminNumber(payment.creditsGranted)}
        </TableCell>
        <TableCell className="whitespace-nowrap text-admin-text">
          {statusLabel(payment.status)}
          <span className="ml-1.5 text-[12px] text-admin-muted">
            {payment.provider}
          </span>
        </TableCell>
      </TableRow>
    ))
  }

  return (
    <div className="space-y-5">
      <AdminPageHeader title="Pembayaran" />

      <AdminToolbar>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            setSearch(searchInput)
            void fetchPage(1, searchInput)
          }}
          className="min-w-0 md:flex-1"
        >
          <AdminSearchField
            aria-label="Cari pembayaran"
            data-testid="admin-payments-search"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Cari email pengguna atau nomor pesanan..."
          />
        </form>
      </AdminToolbar>

      <div
        data-testid="admin-payments-table"
        aria-busy={isLoading}
        className="overflow-hidden rounded-lg border border-admin-border"
      >
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Waktu</TableHead>
              <TableHead>Pengguna</TableHead>
              <TableHead>Paket</TableHead>
              <TableHead className="text-right">Jumlah</TableHead>
              <TableHead className="text-right">Kredit</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>{renderBody()}</TableBody>
        </Table>

        {error && (
          <AdminNotice tone="error" role="alert">
            {error}
          </AdminNotice>
        )}

        <div className="border-t border-admin-border">
          <TablePagination
            ariaLabel="Navigasi pembayaran"
            page={data.page}
            totalPages={totalPages}
            total={data.total}
            pageSize={data.limit}
            disabled={isLoading}
            onPageChange={(next) => void fetchPage(next, search)}
          />
        </div>
      </div>
    </div>
  )
}
