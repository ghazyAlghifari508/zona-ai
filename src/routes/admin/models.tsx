import {
  Add01Icon,
  Delete02Icon,
  EyeIcon,
  Link01Icon,
  Loading03Icon,
  PencilEdit01Icon,
  ToggleOffIcon,
  ToggleOnIcon,
} from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { useQueryClient } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AdminButton } from '../../components/admin/AdminButton'
import {
  AdminDialogContent,
  AdminDialogDescription,
  AdminDialogTitle,
} from '../../components/admin/AdminDialog'
import {
  AdminField,
  AdminInput,
  AdminSelect,
  AdminTextarea,
} from '../../components/admin/AdminFormControls'
import { AdminNotice } from '../../components/admin/AdminNotice'
import { AdminPageHeader } from '../../components/admin/AdminPageHeader'
import {
  AdminRowMenu,
  AdminRowMenuItem,
  AdminRowMenuSeparator,
} from '../../components/admin/AdminRowMenu'
import { AdminTableState } from '../../components/admin/AdminTableState'
import {
  AdminSearchField,
  AdminToolbar,
  AdminToolbarGroup,
} from '../../components/admin/AdminToolbar'
import { TablePagination } from '../../components/admin/TablePagination'
import { modelCatalogQueryKey } from '../../components/chat/useModelCatalog'
import {
  Dialog,
  DialogClose,
  DialogFooter,
  DialogHeader,
} from '../../components/ui/dialog'
import { NativeSelectOption } from '../../components/ui/native-select'
import { ProviderIcon } from '../../components/ui/ProviderIcons'
import { StatusText } from '../../components/ui/StatusText'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../components/ui/table'
import { formatAdminNumber } from '../../lib/admin/format'
import type {
  AdminModelListItem,
  AdminModelListResponse,
} from '../../lib/admin/model-list-contract'
import { RESERVED_MODEL_ID } from '../../lib/models/admin-model-input'
import type {
  ConnectionProbe,
  GatewayModelDiscovery,
} from '../../lib/models/model-probe'
import { formatContextWindowTokens } from '../../lib/models/presentation'
import {
  ADMIN_MODEL_PAGE_SIZES,
  ADMIN_MODEL_SEARCH_DEBOUNCE_MS,
} from '../../lib/utils/constants'
import { serverErrorMessage } from '../../lib/utils/errors'
import {
  discoverAdminGatewayModelsFn,
  getAdminModelsFn,
  getModelSettingsFn,
  importAdminModelFn,
  probeAdminModelFn,
  retireAdminModelFn,
  updateAdminModelFn,
  updateModelAvailabilityFn,
} from '../../server/functions/admin-models'

export const Route = createFileRoute('/admin/models')({
  staleTime: 30_000,
  loader: async () => {
    const [settings, list] = await Promise.all([
      getModelSettingsFn(),
      getAdminModelsFn({
        data: { page: 1, pageSize: ADMIN_MODEL_PAGE_SIZES[0] },
      }),
    ])
    return { list, settings }
  },
  component: AdminModelsPage,
})

export type EvaluationStatus =
  | 'legacy'
  | 'pending'
  | 'verified'
  | 'failed'
  | 'inconclusive'

type VisionStatus = AdminModelListItem['visionStatus']

export interface ModelCatalogItem {
  id: string
  name: string
  provider: string
  vendor?: string
  cost: number | null
  contextWindow: number | null
  evaluationStatus?: EvaluationStatus
  visionStatus?: VisionStatus
  status?: 'active' | 'inactive' | 'retired'
  description?: string
  lastCheckedAt?: string | null
}

export interface ModelSettingItem {
  id?: string
  modelId: string
  isActive: boolean
  disabledReason: string | null
  updatedBy?: string | null
  createdAt?: Date | string | null
  updatedAt?: Date | string | null
}

export interface AdminModelsViewProps {
  initialData: AdminModelListResponse
  initialSettings: ModelSettingItem[]
}

function toModelCatalogItem(entry: AdminModelListItem): ModelCatalogItem {
  return {
    id: entry.id,
    name: entry.displayName,
    provider: entry.provider,
    vendor: entry.vendor,
    cost:
      entry.creditCost === null
        ? null
        : typeof entry.creditCost === 'number'
          ? entry.creditCost
          : entry.creditCost.max,
    contextWindow: entry.metadata.contextWindow,
    evaluationStatus: entry.evaluationStatus,
    visionStatus: entry.visionStatus,
    status: entry.status,
    description: entry.description,
    lastCheckedAt: entry.lastCheckedAt,
  }
}

interface ModelForm {
  displayName: string
  vendor: string
  provider: string
  description: string
  searchAliases: string
}

const emptyForm: ModelForm = {
  displayName: '',
  vendor: '',
  provider: '',
  description: '',
  searchAliases: '',
}

type StatusMessage = { type: 'success' | 'error'; text: string } | null

function errorMessage(error: unknown, fallback: string): string {
  return serverErrorMessage(error, fallback)
}

function isEvaluated(status: EvaluationStatus | undefined): boolean {
  return status === undefined || status === 'legacy' || status === 'verified'
}

function visionLabel(status: VisionStatus | undefined): string {
  switch (status) {
    case 'supported':
      return 'Vision'
    case 'unsupported':
      return 'Tanpa vision'
    case 'inconclusive':
      return 'Belum pasti'
    case 'unverified':
      return 'Tidak lolos uji'
    case 'not-tested':
    case undefined:
      return 'Belum diuji'
  }
}

function outcomeLabel(outcome: ConnectionProbe['outcome']): string {
  switch (outcome) {
    case 'valid':
      return 'Berhasil'
    case 'unknown':
      return 'Route tidak dikenal'
    case 'auth_failure':
      return 'Autentikasi gagal'
    case 'rate_limit':
      return 'Terkena pembatasan'
    case 'timeout':
      return 'Waktu habis'
    case 'upstream_error':
      return 'Gangguan gateway'
    case 'invalid_response':
      return 'Respons tidak valid'
  }
}

type PageSize = AdminModelListResponse['pagination']['pageSize']
type StatusFilter = 'all' | 'active' | 'inactive'

interface ListFetchParams {
  page: number
  search: string
  provider: string
  status: StatusFilter
  pageSize: PageSize
}

function isPageSize(value: number): value is PageSize {
  return ADMIN_MODEL_PAGE_SIZES.some((size) => size === value)
}

function isStatusFilter(value: string): value is StatusFilter {
  return value === 'all' || value === 'active' || value === 'inactive'
}

export function AdminModelsView({
  initialData,
  initialSettings,
}: AdminModelsViewProps) {
  const queryClient = useQueryClient()
  const [models, setModels] = useState(() =>
    initialData.items.map(toModelCatalogItem),
  )
  const [pagination, setPagination] = useState(initialData.pagination)
  const [providers, setProviders] = useState(initialData.providers)
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [providerFilter, setProviderFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [pageSize, setPageSize] = useState<PageSize>(
    initialData.pagination.pageSize,
  )
  const [isFetchingList, setIsFetchingList] = useState(false)
  const [listError, setListError] = useState<string | null>(null)
  const requestIdRef = useRef(0)
  const hasMountedRef = useRef(false)
  const [settingsMap, setSettingsMap] = useState<
    Map<string, { isActive: boolean; disabledReason: string | null }>
  >(() => {
    const map = new Map<
      string,
      { isActive: boolean; disabledReason: string | null }
    >()
    for (const s of initialSettings) {
      map.set(s.modelId, {
        isActive: s.isActive,
        disabledReason: s.disabledReason,
      })
    }
    return map
  })

  const [addOpen, setAddOpen] = useState(false)
  const [addStep, setAddStep] = useState<1 | 2>(1)
  const [modelIdInput, setModelIdInput] = useState('')
  const [addForm, setAddForm] = useState<ModelForm>(emptyForm)
  const [discovered, setDiscovered] = useState<GatewayModelDiscovery | null>(
    null,
  )
  const [probeResult, setProbeResult] = useState<ConnectionProbe | null>(null)
  const [probeError, setProbeError] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)

  const [editTarget, setEditTarget] = useState<ModelCatalogItem | null>(null)
  const [editForm, setEditForm] = useState<ModelForm>(emptyForm)
  const [deleteTarget, setDeleteTarget] = useState<ModelCatalogItem | null>(
    null,
  )
  const [targetModelToDisable, setTargetModelToDisable] =
    useState<ModelCatalogItem | null>(null)
  const [disabledReason, setDisabledReason] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [statusMessage, setStatusMessage] = useState<StatusMessage>(null)

  const invalidateRelatedQueries = () => {
    void queryClient.invalidateQueries({ queryKey: modelCatalogQueryKey })
    void queryClient.invalidateQueries({ queryKey: ['admin-models'] })
    void queryClient.invalidateQueries({ queryKey: ['admin-metrics'] })
    void queryClient.invalidateQueries({ queryKey: ['admin-audit'] })
  }

  const fetchList = useCallback(async (params: ListFetchParams) => {
    const requestId = ++requestIdRef.current
    setIsFetchingList(true)
    setListError(null)
    try {
      const result = await getAdminModelsFn({
        data: {
          page: params.page,
          pageSize: params.pageSize,
          search: params.search || undefined,
          provider: params.provider === 'all' ? undefined : params.provider,
          status: params.status === 'all' ? undefined : params.status,
        },
      })

      if (requestId !== requestIdRef.current) return
      setModels(result.items.map(toModelCatalogItem))
      setPagination(result.pagination)
      setProviders(result.providers)
    } catch (error) {
      if (requestId !== requestIdRef.current) return
      setListError(errorMessage(error, 'Gagal memuat daftar model.'))
    } finally {
      if (requestId === requestIdRef.current) setIsFetchingList(false)
    }
  }, [])

  useEffect(() => {
    const timer = setTimeout(
      () => setDebouncedSearch(search.trim()),
      ADMIN_MODEL_SEARCH_DEBOUNCE_MS,
    )
    return () => clearTimeout(timer)
  }, [search])

  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true
      return
    }
    void fetchList({
      page: 1,
      search: debouncedSearch,
      provider: providerFilter,
      status: statusFilter,
      pageSize,
    })
  }, [debouncedSearch, providerFilter, statusFilter, pageSize, fetchList])

  const refreshList = useCallback(async () => {
    await fetchList({
      page: pagination.page,
      search: debouncedSearch,
      provider: providerFilter,
      status: statusFilter,
      pageSize,
    })
  }, [
    fetchList,
    pagination.page,
    debouncedSearch,
    providerFilter,
    statusFilter,
    pageSize,
  ])

  const resetFilters = () => {
    setSearch('')
    setDebouncedSearch('')
    setProviderFilter('all')
    setStatusFilter('all')
  }

  const isModelActive = (modelId: string): boolean =>
    settingsMap.get(modelId)?.isActive ?? true

  const getModelDisabledReason = (modelId: string): string | null =>
    settingsMap.get(modelId)?.disabledReason ?? null

  const resetAddDialog = () => {
    setAddStep(1)
    setModelIdInput('')
    setAddForm(emptyForm)
    setDiscovered(null)
    setProbeResult(null)
    setProbeError(null)
  }

  const handleCheckModel = async () => {
    const modelId = modelIdInput.trim()
    if (!modelId) {
      setProbeError('Masukkan ID model yang tersedia di 9Router.')
      return
    }
    setChecking(true)
    setProbeError(null)
    let found: GatewayModelDiscovery | null = null
    try {
      const entries = await discoverAdminGatewayModelsFn()
      found = entries.find((entry) => entry.id === modelId) ?? null
    } catch {
      found = null
    }
    try {
      const result = await probeAdminModelFn({ data: { modelId } })
      setProbeResult(result)
      setDiscovered(found)
      setAddForm((current) => ({
        ...current,
        displayName: current.displayName || found?.label || '',
        vendor: current.vendor || found?.provider || '',
        provider: current.provider || found?.provider?.toLowerCase() || '',
      }))
      setAddStep(2)
    } catch (error) {
      setProbeError(
        errorMessage(error, 'Model tidak dapat diperiksa saat ini.'),
      )
    } finally {
      setChecking(false)
    }
  }

  const handleImportModel = async () => {
    const modelId = modelIdInput.trim()
    setIsSubmitting(true)
    setStatusMessage(null)
    try {
      await importAdminModelFn({
        data: {
          modelId,
          displayName: addForm.displayName.trim(),
          vendor: addForm.vendor.trim(),
          provider: addForm.provider.trim(),
          description: addForm.description.trim(),
          searchAliases: addForm.searchAliases
            .split(',')
            .map((alias) => alias.trim())
            .filter(Boolean),
          contextWindow: discovered?.contextWindow ?? null,
        },
      })
      await refreshList()
      setSettingsMap((current) => {
        const next = new Map(current)
        next.set(modelId, { isActive: true, disabledReason: null })
        return next
      })
      setStatusMessage({
        type: 'success',
        text: `${modelId} disimpan sebagai draft Belum dievaluasi.`,
      })
      setAddOpen(false)
      resetAddDialog()
      invalidateRelatedQueries()
    } catch (error) {
      setProbeError(errorMessage(error, 'Gagal menyimpan model.'))
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleUpdateStatus = async (
    modelId: string,
    isActive: boolean,
    reason: string | null,
  ) => {
    setIsSubmitting(true)
    setStatusMessage(null)
    try {
      await updateModelAvailabilityFn({
        data: { modelId, isActive, disabledReason: reason },
      })
      setSettingsMap((prev) => {
        const next = new Map(prev)
        next.set(modelId, { isActive, disabledReason: reason })
        return next
      })
      setStatusMessage({
        type: 'success',
        text: `Status ${modelId} berhasil diperbarui.`,
      })
      setTargetModelToDisable(null)
      invalidateRelatedQueries()
      await refreshList()
    } catch (error) {
      setStatusMessage({
        type: 'error',
        text: errorMessage(error, 'Gagal memperbarui status model.'),
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  const openEdit = (model: ModelCatalogItem) => {
    setEditTarget(model)
    setEditForm({
      displayName: model.name,
      vendor: model.vendor ?? '',
      provider: model.provider,
      description: model.description ?? '',
      searchAliases: '',
    })
  }

  const handleUpdateModel = async () => {
    if (!editTarget) return
    setIsSubmitting(true)
    setStatusMessage(null)
    try {
      await updateAdminModelFn({
        data: {
          modelId: editTarget.id,
          displayName: editForm.displayName.trim(),
          vendor: editForm.vendor.trim(),
          provider: editForm.provider.trim(),
          description: editForm.description.trim(),
          searchAliases: editForm.searchAliases
            .split(',')
            .map((alias) => alias.trim())
            .filter(Boolean),
        },
      })

      setStatusMessage({
        type: 'success',
        text: `Metadata ${editTarget.id} berhasil diperbarui.`,
      })
      setEditTarget(null)
      invalidateRelatedQueries()
      await refreshList()
    } catch (error) {
      setStatusMessage({
        type: 'error',
        text: errorMessage(error, 'Gagal memperbarui metadata model.'),
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleProbeModel = async (model: ModelCatalogItem) => {
    setIsSubmitting(true)
    setStatusMessage(null)
    try {
      const result = await probeAdminModelFn({ data: { modelId: model.id } })
      setModels((current) =>
        current.map((entry) =>
          entry.id === model.id
            ? { ...entry, lastCheckedAt: result.checkedAt }
            : entry,
        ),
      )
      setStatusMessage({
        type: result.outcome === 'valid' ? 'success' : 'error',
        text: `${model.id}: ${outcomeLabel(result.outcome)}. ${result.message}`,
      })
      invalidateRelatedQueries()
    } catch (error) {
      setStatusMessage({
        type: 'error',
        text: errorMessage(error, 'Uji koneksi gagal.'),
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleRetireModel = async () => {
    if (!deleteTarget) return
    setIsSubmitting(true)
    setStatusMessage(null)
    try {
      await retireAdminModelFn({ data: { modelId: deleteTarget.id } })

      setSettingsMap((current) => {
        const next = new Map(current)
        next.set(deleteTarget.id, {
          isActive: false,
          disabledReason: null,
        })
        return next
      })
      setStatusMessage({
        type: 'success',
        text: `${deleteTarget.id} dihapus dari pilihan model. Riwayat tetap tersimpan.`,
      })
      setDeleteTarget(null)
      invalidateRelatedQueries()
      await refreshList()
    } catch (error) {
      setStatusMessage({
        type: 'error',
        text: errorMessage(error, 'Gagal menghapus model.'),
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  const hasActiveFilters =
    search.trim() !== '' || providerFilter !== 'all' || statusFilter !== 'all'

  const renderRows = () => {
    if (models.length === 0) {
      return (
        <AdminTableState
          colSpan={7}
          title="0 model"
          description="Tidak ada model yang cocok"
          action={
            hasActiveFilters ? (
              <AdminButton variant="secondary" size="sm" onClick={resetFilters}>
                Hapus filter
              </AdminButton>
            ) : undefined
          }
        />
      )
    }

    return models.map((model) => {
      const active = isModelActive(model.id)
      const reason = getModelDisabledReason(model.id)
      const evaluated = isEvaluated(model.evaluationStatus)
      return (
        <TableRow
          key={model.id}
          data-testid={`model-row-${model.id}`}
          data-page={pagination.page}
        >
          <TableCell>
            <div className="flex items-center gap-2.5">
              <ProviderIcon
                provider={model.provider || model.vendor || ''}
                size={20}
              />
              <div className="min-w-0">
                <p
                  className="truncate font-medium text-admin-text"
                  title={model.name}
                >
                  {model.name}
                </p>
                <p
                  className="truncate font-mono text-[11px] text-admin-muted"
                  title={model.id}
                >
                  {model.id}
                </p>
              </div>
            </div>
          </TableCell>
          <TableCell className="whitespace-nowrap">
            <StatusText tone="default">
              {model.vendor || model.provider}
            </StatusText>
          </TableCell>
          <TableCell className="text-right whitespace-nowrap tabular-nums text-admin-text">
            {model.cost === null ? '—' : formatAdminNumber(model.cost)}
          </TableCell>
          <TableCell className="whitespace-nowrap text-admin-muted">
            {formatContextWindowTokens(model.contextWindow)}
          </TableCell>
          <TableCell className="whitespace-nowrap">
            <span className="inline-flex items-center gap-1.5 text-[13px] text-admin-text">
              {model.visionStatus === 'supported' &&
              model.id !== RESERVED_MODEL_ID ? (
                <HugeiconsIcon
                  icon={EyeIcon}
                  size={14}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              ) : null}
              <span
                className={
                  model.visionStatus === 'supported'
                    ? 'text-admin-text'
                    : 'text-admin-muted'
                }
              >
                {model.id === RESERVED_MODEL_ID
                  ? 'Tergantung model'
                  : visionLabel(model.visionStatus)}
              </span>
            </span>
          </TableCell>
          <TableCell>
            {!evaluated ? (
              <span data-testid={`model-evaluation-${model.id}`}>
                <StatusText>Belum dievaluasi</StatusText>
              </span>
            ) : active ? (
              <StatusText tone="success">Aktif</StatusText>
            ) : (
              <div className="flex flex-col gap-0.5">
                <StatusText tone="danger">Nonaktif</StatusText>
                {reason && (
                  <span
                    className="max-w-[240px] text-[12px] leading-snug break-words text-admin-muted"
                    title={reason}
                  >
                    {reason}
                  </span>
                )}
              </div>
            )}
          </TableCell>
          <TableCell className="w-12 text-right">
            {model.id === RESERVED_MODEL_ID ? null : (
              <AdminRowMenu
                label={`Aksi untuk ${model.name}`}
                testId={`model-actions-${model.id}`}
                disabled={isSubmitting}
              >
                {evaluated && (
                  <>
                    <AdminRowMenuItem
                      data-testid={`model-toggle-${model.id}`}
                      onSelect={() => {
                        if (active) {
                          setTargetModelToDisable(model)
                        } else {
                          void handleUpdateStatus(model.id, true, null)
                        }
                      }}
                    >
                      <HugeiconsIcon
                        icon={active ? ToggleOffIcon : ToggleOnIcon}
                        size={14}
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      {active ? 'Nonaktifkan model' : 'Aktifkan model'}
                    </AdminRowMenuItem>
                    <AdminRowMenuSeparator />
                  </>
                )}
                <AdminRowMenuItem
                  data-testid={`model-edit-${model.id}`}
                  onSelect={() => openEdit(model)}
                >
                  <HugeiconsIcon
                    icon={PencilEdit01Icon}
                    size={14}
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  Edit model
                </AdminRowMenuItem>
                <AdminRowMenuItem
                  data-testid={`model-probe-${model.id}`}
                  onSelect={() => void handleProbeModel(model)}
                >
                  <HugeiconsIcon
                    icon={Link01Icon}
                    size={14}
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  Uji koneksi
                </AdminRowMenuItem>
                <AdminRowMenuSeparator />
                <AdminRowMenuItem
                  destructive
                  data-testid={`model-delete-${model.id}`}
                  onSelect={() => setDeleteTarget(model)}
                >
                  <HugeiconsIcon
                    icon={Delete02Icon}
                    size={14}
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  Hapus model
                </AdminRowMenuItem>
              </AdminRowMenu>
            )}
          </TableCell>
        </TableRow>
      )
    })
  }

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="Model AI"
        actions={
          <AdminButton
            variant="primary"
            data-testid="add-model-trigger"
            onClick={() => {
              resetAddDialog()
              setAddOpen(true)
            }}
          >
            <HugeiconsIcon
              icon={Add01Icon}
              size={14}
              strokeWidth={1.75}
              aria-hidden="true"
            />
            Tambah model
          </AdminButton>
        }
      />

      {statusMessage && (
        <AdminNotice
          tone={statusMessage.type === 'success' ? 'success' : 'error'}
          role="status"
        >
          {statusMessage.text}
        </AdminNotice>
      )}

      <AdminToolbar>
        <AdminSearchField
          aria-label="Cari model"
          placeholder="Cari model..."
          data-testid="model-search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="md:max-w-xs"
        />
        <AdminToolbarGroup>
          <AdminSelect
            aria-label="Filter provider"
            data-testid="model-provider-filter"
            value={providerFilter}
            onChange={(e) => setProviderFilter(e.target.value)}
          >
            <NativeSelectOption value="all">Semua provider</NativeSelectOption>
            {providers.map((p) => (
              <NativeSelectOption key={p} value={p}>
                {p}
              </NativeSelectOption>
            ))}
          </AdminSelect>
          <AdminSelect
            aria-label="Filter status"
            data-testid="model-status-filter"
            value={statusFilter}
            onChange={(e) => {
              const value = e.target.value
              if (isStatusFilter(value)) setStatusFilter(value)
            }}
          >
            <NativeSelectOption value="all">Semua status</NativeSelectOption>
            <NativeSelectOption value="active">Aktif</NativeSelectOption>
            <NativeSelectOption value="inactive">Nonaktif</NativeSelectOption>
          </AdminSelect>
        </AdminToolbarGroup>
      </AdminToolbar>

      <div
        data-testid="admin-models-table"
        className="overflow-hidden rounded-lg border border-admin-border"
      >
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Model</TableHead>
              <TableHead>Provider</TableHead>
              <TableHead className="text-right">Kredit</TableHead>
              <TableHead>Konteks</TableHead>
              <TableHead>Vision</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="w-12 text-right">
                <span className="sr-only">Aksi</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>{renderRows()}</TableBody>
        </Table>

        {listError && (
          <AdminNotice
            tone="error"
            role="alert"
            testId="model-list-error"
            action={
              <AdminButton
                variant="ghost"
                size="sm"
                data-testid="model-list-retry"
                onClick={() => void refreshList()}
              >
                Coba lagi
              </AdminButton>
            }
          >
            {listError}
          </AdminNotice>
        )}
        <div className="border-t border-admin-border">
          <TablePagination
            ariaLabel="Navigasi halaman model"
            page={pagination.page}
            totalPages={pagination.totalPages}
            total={pagination.total}
            pageSize={pageSize}
            pageSizes={ADMIN_MODEL_PAGE_SIZES}
            pageSizeTestId="model-page-size"
            disabled={isFetchingList}
            onPageChange={(page) =>
              void fetchList({
                page,
                search: debouncedSearch,
                provider: providerFilter,
                status: statusFilter,
                pageSize,
              })
            }
            onPageSizeChange={(size) => {
              if (isPageSize(size)) setPageSize(size)
            }}
          />
        </div>
      </div>

      <Dialog
        open={addOpen}
        onOpenChange={(open) => {
          if (!open && !isSubmitting && !checking) setAddOpen(false)
        }}
      >
        <AdminDialogContent className="max-w-lg">
          <DialogHeader>
            <AdminDialogTitle>Tambah model AI</AdminDialogTitle>
            <AdminDialogDescription>
              Masukkan ID model yang tersedia di 9Router.
            </AdminDialogDescription>
          </DialogHeader>

          <div className="space-y-4 text-[13px]">
            <AdminField label="Model ID" htmlFor="model-id-input">
              <AdminInput
                id="model-id-input"
                value={modelIdInput}
                onChange={(event) => setModelIdInput(event.target.value)}
                disabled={addStep === 2 || checking || isSubmitting}
                placeholder="exact/provider/model:free"
                className="font-mono text-[12px]"
              />
            </AdminField>

            {addStep === 1 ? (
              <AdminButton
                variant="secondary"
                data-testid="check-model-trigger"
                onClick={() => void handleCheckModel()}
                disabled={checking || modelIdInput.trim().length === 0}
              >
                {checking && (
                  <HugeiconsIcon
                    icon={Loading03Icon}
                    size={14}
                    className="animate-spin"
                  />
                )}
                Periksa model
              </AdminButton>
            ) : (
              <>
                <div
                  data-testid="probe-result"
                  className="space-y-1 rounded-md border border-admin-border bg-admin-sidebar p-3"
                >
                  <p className="font-medium text-admin-text">
                    Koneksi:{' '}
                    {probeResult ? outcomeLabel(probeResult.outcome) : '—'}
                  </p>
                  {probeResult && (
                    <p className="text-[12px] text-admin-muted">
                      {probeResult.message}
                    </p>
                  )}
                  <p className="text-[12px] text-admin-muted">
                    Kapasitas konteks:{' '}
                    {formatContextWindowTokens(
                      discovered?.contextWindow ?? null,
                    )}
                  </p>
                  <p className="text-[12px] text-admin-muted">
                    Evaluasi: Belum dievaluasi (model belum tersedia di
                    workspace)
                  </p>
                </div>

                <div className="grid gap-3 md:grid-cols-2">
                  <AdminField label="Nama tampilan" htmlFor="add-display-name">
                    <AdminInput
                      id="add-display-name"
                      data-testid="add-display-name"
                      value={addForm.displayName}
                      onChange={(event) =>
                        setAddForm((current) => ({
                          ...current,
                          displayName: event.target.value,
                        }))
                      }
                    />
                  </AdminField>
                  <AdminField label="Vendor" htmlFor="add-vendor">
                    <AdminInput
                      id="add-vendor"
                      data-testid="add-vendor"
                      value={addForm.vendor}
                      onChange={(event) =>
                        setAddForm((current) => ({
                          ...current,
                          vendor: event.target.value,
                        }))
                      }
                    />
                  </AdminField>
                  <AdminField label="Provider" htmlFor="add-provider">
                    <AdminInput
                      id="add-provider"
                      data-testid="add-provider"
                      value={addForm.provider}
                      onChange={(event) =>
                        setAddForm((current) => ({
                          ...current,
                          provider: event.target.value,
                        }))
                      }
                    />
                  </AdminField>
                  <AdminField label="Search aliases" htmlFor="add-aliases">
                    <AdminInput
                      id="add-aliases"
                      data-testid="add-aliases"
                      value={addForm.searchAliases}
                      onChange={(event) =>
                        setAddForm((current) => ({
                          ...current,
                          searchAliases: event.target.value,
                        }))
                      }
                    />
                  </AdminField>
                </div>
                <AdminField label="Deskripsi" htmlFor="add-description">
                  <AdminTextarea
                    id="add-description"
                    data-testid="add-description"
                    value={addForm.description}
                    onChange={(event) =>
                      setAddForm((current) => ({
                        ...current,
                        description: event.target.value,
                      }))
                    }
                    rows={2}
                  />
                </AdminField>
              </>
            )}

            {probeError && (
              <AdminNotice tone="error" role="alert">
                {probeError}
              </AdminNotice>
            )}
          </div>

          <DialogFooter className="gap-2">
            <DialogClose asChild>
              <AdminButton
                variant="secondary"
                disabled={isSubmitting || checking}
              >
                Batal
              </AdminButton>
            </DialogClose>
            {addStep === 2 && (
              <AdminButton
                variant="primary"
                data-testid="submit-add-model"
                disabled={
                  isSubmitting ||
                  addForm.displayName.trim().length === 0 ||
                  addForm.vendor.trim().length === 0 ||
                  addForm.provider.trim().length === 0
                }
                onClick={() => void handleImportModel()}
              >
                {isSubmitting && (
                  <HugeiconsIcon
                    icon={Loading03Icon}
                    size={14}
                    className="animate-spin"
                  />
                )}
                Tambah model
              </AdminButton>
            )}
          </DialogFooter>
        </AdminDialogContent>
      </Dialog>

      <Dialog
        open={editTarget !== null}
        onOpenChange={(open) => {
          if (!open && !isSubmitting) setEditTarget(null)
        }}
      >
        <AdminDialogContent className="max-w-lg">
          <DialogHeader>
            <AdminDialogTitle>Edit model</AdminDialogTitle>
            <AdminDialogDescription>
              ID model tidak dapat diubah. Tambahkan model baru jika ID-nya
              berbeda.
            </AdminDialogDescription>
          </DialogHeader>
          {editTarget && (
            <div className="grid gap-3 text-[13px] md:grid-cols-2">
              <AdminField label="Nama tampilan" htmlFor="edit-display-name">
                <AdminInput
                  id="edit-display-name"
                  data-testid="edit-display-name"
                  value={editForm.displayName}
                  onChange={(event) =>
                    setEditForm((current) => ({
                      ...current,
                      displayName: event.target.value,
                    }))
                  }
                />
              </AdminField>
              <AdminField label="Vendor" htmlFor="edit-vendor">
                <AdminInput
                  id="edit-vendor"
                  data-testid="edit-vendor"
                  value={editForm.vendor}
                  onChange={(event) =>
                    setEditForm((current) => ({
                      ...current,
                      vendor: event.target.value,
                    }))
                  }
                />
              </AdminField>
              <AdminField label="Provider" htmlFor="edit-provider">
                <AdminInput
                  id="edit-provider"
                  data-testid="edit-provider"
                  value={editForm.provider}
                  onChange={(event) =>
                    setEditForm((current) => ({
                      ...current,
                      provider: event.target.value,
                    }))
                  }
                />
              </AdminField>
              <AdminField label="Search aliases" htmlFor="edit-aliases">
                <AdminInput
                  id="edit-aliases"
                  data-testid="edit-aliases"
                  value={editForm.searchAliases}
                  onChange={(event) =>
                    setEditForm((current) => ({
                      ...current,
                      searchAliases: event.target.value,
                    }))
                  }
                />
              </AdminField>
              <div className="md:col-span-2">
                <AdminField label="Deskripsi" htmlFor="edit-description">
                  <AdminTextarea
                    id="edit-description"
                    data-testid="edit-description"
                    value={editForm.description}
                    onChange={(event) =>
                      setEditForm((current) => ({
                        ...current,
                        description: event.target.value,
                      }))
                    }
                    rows={2}
                  />
                </AdminField>
              </div>
            </div>
          )}
          <DialogFooter className="gap-2">
            <DialogClose asChild>
              <AdminButton variant="secondary" disabled={isSubmitting}>
                Batal
              </AdminButton>
            </DialogClose>
            <AdminButton
              variant="primary"
              data-testid="submit-edit-model"
              disabled={
                isSubmitting || editForm.displayName.trim().length === 0
              }
              onClick={() => void handleUpdateModel()}
            >
              Simpan perubahan
            </AdminButton>
          </DialogFooter>
        </AdminDialogContent>
      </Dialog>

      <Dialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open && !isSubmitting) setDeleteTarget(null)
        }}
      >
        <AdminDialogContent className="max-w-md">
          <DialogHeader>
            <AdminDialogTitle>Hapus model?</AdminDialogTitle>
            <AdminDialogDescription>
              {deleteTarget?.name} akan dihapus dari pilihan model di Zona.ai.
              Percakapan dan riwayat penggunaan sebelumnya tetap tersimpan.
            </AdminDialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <DialogClose asChild>
              <AdminButton variant="secondary" disabled={isSubmitting}>
                Batal
              </AdminButton>
            </DialogClose>
            <AdminButton
              variant="danger"
              data-testid="confirm-retire-model"
              disabled={isSubmitting}
              onClick={() => void handleRetireModel()}
            >
              {isSubmitting && (
                <HugeiconsIcon
                  icon={Loading03Icon}
                  size={14}
                  className="animate-spin"
                />
              )}
              Hapus model
            </AdminButton>
          </DialogFooter>
        </AdminDialogContent>
      </Dialog>

      <Dialog
        open={targetModelToDisable !== null}
        onOpenChange={(open) => {
          if (!open && !isSubmitting) {
            setTargetModelToDisable(null)
            setDisabledReason('')
          }
        }}
      >
        <AdminDialogContent className="max-w-md">
          <DialogHeader>
            <AdminDialogTitle>Nonaktifkan model AI</AdminDialogTitle>
            <AdminDialogDescription>
              Model ini tidak akan dapat dipilih atau dipanggil oleh pengguna di
              chat workspace selama dinonaktifkan.
            </AdminDialogDescription>
          </DialogHeader>

          {targetModelToDisable && (
            <div className="space-y-4 text-[13px]">
              <div className="flex items-center gap-3 rounded-md border border-admin-border bg-admin-sidebar p-3">
                <ProviderIcon
                  provider={
                    targetModelToDisable.provider ||
                    targetModelToDisable.vendor ||
                    ''
                  }
                  size={20}
                />
                <div className="min-w-0">
                  <p className="font-medium text-admin-text">
                    {targetModelToDisable.name}
                  </p>
                  <p className="font-mono text-[11px] text-admin-muted">
                    {targetModelToDisable.id}
                  </p>
                </div>
              </div>

              <AdminField
                label="Alasan penonaktifan / pemeliharaan"
                htmlFor="disabled-reason-input"
              >
                <AdminTextarea
                  id="disabled-reason-input"
                  value={disabledReason}
                  onChange={(e) => setDisabledReason(e.target.value)}
                  rows={3}
                />
              </AdminField>
            </div>
          )}

          <DialogFooter className="gap-2">
            <DialogClose asChild>
              <AdminButton variant="secondary" disabled={isSubmitting}>
                Batal
              </AdminButton>
            </DialogClose>
            <AdminButton
              variant="danger"
              disabled={isSubmitting}
              onClick={() => {
                if (targetModelToDisable) {
                  void handleUpdateStatus(
                    targetModelToDisable.id,
                    false,
                    disabledReason.trim() ? disabledReason.trim() : null,
                  )
                }
              }}
            >
              {isSubmitting && (
                <HugeiconsIcon
                  icon={Loading03Icon}
                  size={14}
                  className="animate-spin"
                />
              )}
              Nonaktifkan model
            </AdminButton>
          </DialogFooter>
        </AdminDialogContent>
      </Dialog>
    </div>
  )
}

function AdminModelsPage() {
  const loaderData = Route.useLoaderData()
  return (
    <AdminModelsView
      initialData={loaderData.list}
      initialSettings={loaderData.settings}
    />
  )
}
