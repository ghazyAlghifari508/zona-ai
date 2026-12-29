import {
  Add01Icon,
  Alert02Icon,
  CheckmarkCircle02Icon,
  Copy01Icon,
  Delete02Icon,
  Download04Icon,
  EyeIcon,
  Link01Icon,
  Loading03Icon,
  PencilEdit01Icon,
  PlugSocketIcon,
  ToggleOffIcon,
  ToggleOnIcon,
  Upload04Icon,
} from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { useQueryClient } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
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
import { ModelConfigForm } from '../../components/admin/models/ModelConfigForm'
import { ModelImportDialog } from '../../components/admin/models/ModelImportDialog'
import { TablePagination } from '../../components/admin/TablePagination'
import { modelCatalogQueryKey } from '../../components/chat/useModelCatalog'
import {
  Dialog,
  DialogClose,
  DialogFooter,
  DialogHeader,
} from '../../components/ui/dialog'
import { IntelligenceBars } from '../../components/ui/IntelligenceBars'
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
import { Toast } from '../../components/ui/toast'
import {
  buildCreateModelPayload,
  buildUpdateModelPayload,
  emptyModelForm,
  hasFormErrors,
  type ModelFormErrors,
  type ModelFormState,
  modelFormFromDiscovery,
  modelFormFromSource,
  parseModelForm,
} from '../../lib/admin/model-form'
import type {
  AdminModelListItem,
  AdminModelListResponse,
} from '../../lib/admin/model-list-contract'
import { RESERVED_MODEL_ID } from '../../lib/models/admin-model-input'
import { formatIntelligenceIndex } from '../../lib/models/intelligence'
import {
  MODEL_TIERS,
  type ModelTier,
  modelTierLabel,
  numericCreditCost,
} from '../../lib/models/model-policy'
import type { ConnectionProbe } from '../../lib/models/model-probe'
import type { ModelImportApplyResult } from '../../lib/models/model-transfer'
import {
  ADMIN_MODEL_PAGE_SIZES,
  ADMIN_MODEL_SEARCH_DEBOUNCE_MS,
} from '../../lib/utils/constants'
import { serverErrorMessage } from '../../lib/utils/errors'
import type { ModelDiscoveryResult } from '../../server/core/model-discovery'
import {
  checkModelDiscoveryFn,
  exportAdminModelsFn,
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
  routerModelId?: string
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
  iconKey?: string | null
  intelligenceIndex?: number | null
  intelligenceBars?: number | null
  intelligenceScore?: number
  intelligenceLevel?: number
  accessMode?: 'auto' | 'standard' | 'premium'
  accessClass?: 'standard' | 'premium' | null
  modelTier?: ModelTier | null
  creditTier?: string
  capabilities?: AdminModelListItem['capabilities']
  capabilityStatus?: AdminModelListItem['capabilityStatus']
  benchmark?: AdminModelListItem['benchmark']
  searchAliases?: string[]
  isDefault?: boolean
  isActive?: boolean
  disabledReason?: string | null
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
    routerModelId: entry.routerModelId,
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
    iconKey: entry.iconKey,
    intelligenceIndex: entry.intelligenceIndex,
    intelligenceBars: entry.intelligenceBars,
    intelligenceScore: entry.intelligenceScore,
    intelligenceLevel: entry.intelligenceLevel,
    accessMode: entry.accessMode,
    accessClass: entry.accessClass,
    modelTier: entry.modelTier,
    creditTier: entry.creditTier,
    capabilities: entry.capabilities,
    capabilityStatus: entry.capabilityStatus,
    benchmark: entry.benchmark,
    searchAliases: entry.searchAliases,
    isDefault: entry.isDefault,
    isActive: entry.isActive,
    disabledReason: entry.disabledReason,
  }
}

type StatusMessage = { type: 'success' | 'error'; text: string } | null

interface ConnectionToastState {
  id: number
  tone: 'success' | 'error'
  title: string
  message: string
  detail?: string
}

function tierLabelOf(model: ModelCatalogItem): string {
  if (model.modelTier !== undefined) return modelTierLabel(model.modelTier)
  if (model.accessClass === 'premium') return 'Premium'
  if (model.accessClass === 'standard') return 'Standard'
  return 'Belum ditentukan'
}

function creditLabelOf(model: ModelCatalogItem): string {
  const cost = numericCreditCost(model.cost)
  return cost === null ? '—' : `${cost} kredit`
}

function visionStateOf(
  model: ModelCatalogItem,
): 'auto' | 'supported' | 'unsupported' | 'unknown' {
  if (model.id === RESERVED_MODEL_ID || model.isDefault) return 'auto'
  if (model.capabilityStatus) {
    if (model.capabilityStatus.vision === 'supported') return 'supported'
    if (model.capabilityStatus.vision === 'unknown') return 'unknown'
    return 'unsupported'
  }
  if (!model.capabilities) return 'unknown'
  if (model.capabilities.vision) {
    return model.visionStatus === 'supported' ? 'supported' : 'unknown'
  }
  return 'unsupported'
}

type PageSize = AdminModelListResponse['pagination']['pageSize']
type StatusFilter = 'all' | 'active' | 'inactive'
type TierFilter = 'all' | ModelTier

interface ListFetchParams {
  page: number
  search: string
  provider: string
  status: StatusFilter
  tier: TierFilter
  pageSize: PageSize
}

function isPageSize(value: number): value is PageSize {
  return ADMIN_MODEL_PAGE_SIZES.some((size) => size === value)
}

function isStatusFilter(value: string): value is StatusFilter {
  return value === 'all' || value === 'active' || value === 'inactive'
}

function isTierFilter(value: string): value is TierFilter {
  return value === 'all' || MODEL_TIERS.some((tier) => tier === value)
}

function DialogShell({
  title,
  description,
  children,
  footer,
}: {
  title: string
  description?: string
  children: ReactNode
  footer: ReactNode
}) {
  return (
    <AdminDialogContent className="flex max-h-[calc(100dvh-2rem)] w-[min(760px,calc(100vw-1.5rem))] max-w-none flex-col gap-0 overflow-hidden p-0 focus:outline-none focus-visible:outline-none">
      <div className="shrink-0 border-b border-admin-border px-6 py-5">
        <DialogHeader>
          <AdminDialogTitle>{title}</AdminDialogTitle>
          {description && (
            <AdminDialogDescription>{description}</AdminDialogDescription>
          )}
        </DialogHeader>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-5">
        {children}
      </div>
      <div className="shrink-0 border-t border-admin-border bg-admin-surface px-6 py-4">
        <DialogFooter className="gap-2">{footer}</DialogFooter>
      </div>
    </AdminDialogContent>
  )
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
  const [tierFilter, setTierFilter] = useState<TierFilter>('all')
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
    for (const setting of initialSettings) {
      map.set(setting.modelId, {
        isActive: setting.isActive,
        disabledReason: setting.disabledReason,
      })
    }
    return map
  })

  const [addOpen, setAddOpen] = useState(false)
  const [modelIdInput, setModelIdInput] = useState('')
  const [discovery, setDiscovery] = useState<ModelDiscoveryResult | null>(null)
  const [discoveryLoading, setDiscoveryLoading] = useState(false)
  const [discoveryError, setDiscoveryError] = useState<string | null>(null)
  const discoveryRequestRef = useRef(0)
  const [addForm, setAddForm] = useState<ModelFormState>(emptyModelForm)
  const [addErrors, setAddErrors] = useState<ModelFormErrors>({})
  const [addError, setAddError] = useState<string | null>(null)
  const [addSubmitting, setAddSubmitting] = useState(false)
  const addSubmitLockRef = useRef(false)
  const addProbeLockRef = useRef(false)
  const [addProbeLoading, setAddProbeLoading] = useState(false)

  const [editTarget, setEditTarget] = useState<ModelCatalogItem | null>(null)
  const [editForm, setEditForm] = useState<ModelFormState>(emptyModelForm)
  const [editErrors, setEditErrors] = useState<ModelFormErrors>({})
  const [editError, setEditError] = useState<string | null>(null)
  const [editSubmitting, setEditSubmitting] = useState(false)
  const editSubmitLockRef = useRef(false)
  const editProbeLockRef = useRef(false)
  const [editProbeLoading, setEditProbeLoading] = useState(false)

  const [archiveTarget, setArchiveTarget] = useState<ModelCatalogItem | null>(
    null,
  )
  const [disableTarget, setDisableTarget] = useState<ModelCatalogItem | null>(
    null,
  )
  const [disabledReason, setDisabledReason] = useState('')
  const [isMutating, setIsMutating] = useState(false)
  const [statusMessage, setStatusMessage] = useState<StatusMessage>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [connectionToast, setConnectionToast] =
    useState<ConnectionToastState | null>(null)
  const connectionToastIdRef = useRef(0)

  const notifyConnectionResult = (result: ConnectionProbe) => {
    const valid = result.outcome === 'valid'
    setConnectionToast({
      id: ++connectionToastIdRef.current,
      tone: valid ? 'success' : 'error',
      title: valid ? 'Koneksi berhasil' : 'Koneksi gagal',
      message: valid
        ? 'Model berhasil merespons.'
        : 'Model tidak dapat merespons.',
      detail: valid ? undefined : result.message,
    })
  }

  const notifyConnectionError = (error: unknown) => {
    setConnectionToast({
      id: ++connectionToastIdRef.current,
      tone: 'error',
      title: 'Koneksi gagal',
      message: 'Model tidak dapat merespons.',
      detail: serverErrorMessage(error, 'Periksa konfigurasi gateway server.'),
    })
  }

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
          tier: params.tier === 'all' ? undefined : params.tier,
        },
      })
      if (requestId !== requestIdRef.current) return
      const items = result.items.map(toModelCatalogItem)
      setModels(items)
      setPagination(result.pagination)
      setProviders(result.providers)
      setSettingsMap((current) => {
        const next = new Map(current)
        for (const item of items) {
          next.set(item.id, {
            isActive: item.isActive ?? item.status === 'active',
            disabledReason: item.disabledReason ?? null,
          })
        }
        return next
      })
    } catch (error) {
      if (requestId !== requestIdRef.current) return
      setListError(serverErrorMessage(error, 'Gagal memuat daftar model.'))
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
      tier: tierFilter,
      pageSize,
    })
  }, [
    debouncedSearch,
    providerFilter,
    statusFilter,
    tierFilter,
    pageSize,
    fetchList,
  ])

  const refreshList = useCallback(async () => {
    await fetchList({
      page: pagination.page,
      search: debouncedSearch,
      provider: providerFilter,
      status: statusFilter,
      tier: tierFilter,
      pageSize,
    })
  }, [
    fetchList,
    pagination.page,
    debouncedSearch,
    providerFilter,
    statusFilter,
    tierFilter,
    pageSize,
  ])

  const resetFilters = () => {
    setSearch('')
    setDebouncedSearch('')
    setProviderFilter('all')
    setStatusFilter('all')
    setTierFilter('all')
  }

  const isModelActive = (model: ModelCatalogItem): boolean =>
    settingsMap.get(model.id)?.isActive ??
    model.isActive ??
    model.status === 'active'

  const getModelDisabledReason = (model: ModelCatalogItem): string | null =>
    settingsMap.get(model.id)?.disabledReason ?? model.disabledReason ?? null

  const resetAddDialog = () => {
    discoveryRequestRef.current += 1
    setModelIdInput('')
    setDiscovery(null)
    setDiscoveryLoading(false)
    setDiscoveryError(null)
    setAddForm(emptyModelForm())
    setAddErrors({})
    setAddError(null)
    setAddProbeLoading(false)
  }

  const openAddDialog = () => {
    resetAddDialog()
    setAddOpen(true)
  }

  const canConfigure =
    discovery?.outcome === 'found' &&
    discovery.modelId !== null &&
    modelIdInput.trim() === discovery.modelId

  const handleModelIdChange = (value: string) => {
    setModelIdInput(value)
    if (
      discovery !== null ||
      discoveryError !== null ||
      discoveryLoading ||
      addError !== null
    ) {
      discoveryRequestRef.current += 1
      setDiscovery(null)
      setDiscoveryLoading(false)
      setDiscoveryError(null)
      setAddError(null)
      setAddErrors({})
      setAddForm(emptyModelForm())
    }
  }

  const handleCheckModel = async () => {
    const candidate = modelIdInput.trim()
    if (!candidate) {
      setDiscoveryError('Masukkan ID model yang tersedia di 9Router.')
      return
    }
    const requestId = ++discoveryRequestRef.current
    setDiscoveryLoading(true)
    setDiscoveryError(null)
    setDiscovery(null)
    setAddError(null)
    setAddErrors({})
    try {
      const result = await checkModelDiscoveryFn({
        data: { modelId: candidate },
      })
      if (requestId !== discoveryRequestRef.current) return
      setDiscovery(result)
      if (result.outcome === 'found' && result.modelId) {
        const nextForm = modelFormFromDiscovery(
          result.modelId,
          result.suggestion,
        )
        if (result.existing?.reimport && result.existing.displayName) {
          nextForm.displayName =
            nextForm.displayName || result.existing.displayName
        }
        setAddForm(nextForm)
      }
    } catch (error) {
      if (requestId !== discoveryRequestRef.current) return
      setDiscoveryError(
        serverErrorMessage(
          error,
          'Model tidak dapat diperiksa saat ini. Coba lagi.',
        ),
      )
    } finally {
      if (requestId === discoveryRequestRef.current) {
        setDiscoveryLoading(false)
      }
    }
  }

  const handleProbeDiscovered = async () => {
    const targetId = modelIdInput.trim() || discovery?.modelId
    if (!targetId || addProbeLockRef.current) return
    addProbeLockRef.current = true
    setAddProbeLoading(true)
    try {
      const result = await probeAdminModelFn({
        data: { modelId: targetId },
      })
      notifyConnectionResult(result)
    } catch (error) {
      notifyConnectionError(error)
    } finally {
      addProbeLockRef.current = false
      setAddProbeLoading(false)
    }
  }

  const handleAddSubmit = async () => {
    if (!canConfigure || !discovery?.modelId) {
      setAddError('Periksa ulang ID model sebelum menyimpan.')
      return
    }
    const parsed = parseModelForm(addForm)
    if (hasFormErrors(parsed.errors)) {
      setAddErrors(parsed.errors)
      setAddError('Lengkapi field yang ditandai sebelum menyimpan model.')
      return
    }
    if (addForm.isActive && parsed.activationBlockers.length > 0) {
      setAddError(
        `Model belum dapat diaktifkan: ${parsed.activationBlockers.join(' ')}`,
      )
      return
    }
    if (addSubmitLockRef.current) return
    addSubmitLockRef.current = true
    setAddError(null)
    setAddErrors({})
    setAddSubmitting(true)
    try {
      await importAdminModelFn({
        data: buildCreateModelPayload(addForm, discovery.modelId, {
          contextWindow: discovery.suggestion?.contextWindow ?? null,
          maxOutput: discovery.suggestion?.maxOutput ?? null,
          reimport: discovery.existing?.reimport ?? false,
        }),
      })
      setAddOpen(false)
      resetAddDialog()
      setStatusMessage({
        type: 'success',
        text: `Model ${parsed.displayName} berhasil ditambahkan.`,
      })
      setSearch('')
      setDebouncedSearch('')
      setProviderFilter('all')
      setStatusFilter('all')
      setTierFilter('all')
      await fetchList({
        page: 1,
        search: '',
        provider: 'all',
        status: 'all',
        tier: 'all',
        pageSize,
      })
      invalidateRelatedQueries()
    } catch (error) {
      setAddError(
        serverErrorMessage(
          error,
          'Gagal menyimpan model. Periksa kembali konfigurasi.',
        ),
      )
    } finally {
      addSubmitLockRef.current = false
      setAddSubmitting(false)
    }
  }

  const openEdit = (model: ModelCatalogItem) => {
    setEditTarget(model)
    setEditForm(
      modelFormFromSource({
        ...model,
        isActive: isModelActive(model),
      }),
    )
    setEditErrors({})
    setEditError(null)
  }

  const handleEditSubmit = async () => {
    if (!editTarget) return
    const parsed = parseModelForm(editForm)
    if (hasFormErrors(parsed.errors)) {
      setEditErrors(parsed.errors)
      setEditError('Lengkapi field yang ditandai sebelum menyimpan perubahan.')
      return
    }
    if (editForm.isActive && parsed.activationBlockers.length > 0) {
      setEditError(
        `Model belum dapat diaktifkan: ${parsed.activationBlockers.join(' ')}`,
      )
      return
    }
    if (editSubmitLockRef.current) return
    editSubmitLockRef.current = true
    setEditError(null)
    setEditErrors({})
    setEditSubmitting(true)
    try {
      await updateAdminModelFn({
        data: buildUpdateModelPayload(
          editForm,
          editTarget.routerModelId ?? editTarget.id,
        ),
      })
      setEditTarget(null)
      setStatusMessage({
        type: 'success',
        text: `Konfigurasi ${parsed.displayName} berhasil diperbarui.`,
      })
      await refreshList()
      invalidateRelatedQueries()
    } catch (error) {
      setEditError(
        serverErrorMessage(
          error,
          'Gagal memperbarui konfigurasi model. Periksa kembali isian.',
        ),
      )
    } finally {
      editSubmitLockRef.current = false
      setEditSubmitting(false)
    }
  }

  const handleProbeEdit = async () => {
    if (!editTarget || editProbeLockRef.current) return
    editProbeLockRef.current = true
    setEditProbeLoading(true)
    try {
      const result = await probeAdminModelFn({
        data: { modelId: editTarget.routerModelId ?? editTarget.id },
      })
      notifyConnectionResult(result)
    } catch (error) {
      notifyConnectionError(error)
    } finally {
      editProbeLockRef.current = false
      setEditProbeLoading(false)
    }
  }

  const handleUpdateStatus = async (
    model: ModelCatalogItem,
    isActive: boolean,
    reason: string | null,
  ) => {
    setIsMutating(true)
    setStatusMessage(null)
    try {
      await updateModelAvailabilityFn({
        data: {
          modelId: model.routerModelId ?? model.id,
          isActive,
          disabledReason: reason,
        },
      })
      setSettingsMap((previous) => {
        const next = new Map(previous)
        next.set(model.id, { isActive, disabledReason: reason })
        return next
      })
      setStatusMessage({
        type: 'success',
        text: `Status ${model.name} berhasil diperbarui.`,
      })
      setDisableTarget(null)
      setDisabledReason('')
      await refreshList()
      invalidateRelatedQueries()
    } catch (error) {
      setStatusMessage({
        type: 'error',
        text: serverErrorMessage(error, 'Gagal memperbarui status model.'),
      })
    } finally {
      setIsMutating(false)
    }
  }

  const handleProbeModel = async (model: ModelCatalogItem) => {
    setIsMutating(true)
    setStatusMessage(null)
    try {
      const result = await probeAdminModelFn({
        data: { modelId: model.routerModelId ?? model.id },
      })
      setModels((current) =>
        current.map((entry) =>
          entry.id === model.id
            ? { ...entry, lastCheckedAt: result.checkedAt }
            : entry,
        ),
      )
      notifyConnectionResult(result)
      invalidateRelatedQueries()
    } catch (error) {
      notifyConnectionError(error)
    } finally {
      setIsMutating(false)
    }
  }

  const handleRetireModel = async () => {
    if (!archiveTarget) return
    setIsMutating(true)
    setStatusMessage(null)
    try {
      await retireAdminModelFn({
        data: { modelId: archiveTarget.routerModelId ?? archiveTarget.id },
      })
      setSettingsMap((current) => {
        const next = new Map(current)
        next.set(archiveTarget.id, { isActive: false, disabledReason: null })
        return next
      })
      setStatusMessage({
        type: 'success',
        text: `${archiveTarget.name} diarsipkan dari pilihan model. Riwayat percakapan tetap tersimpan.`,
      })
      setArchiveTarget(null)
      await refreshList()
      invalidateRelatedQueries()
    } catch (error) {
      setStatusMessage({
        type: 'error',
        text: serverErrorMessage(error, 'Gagal mengarsipkan model.'),
      })
    } finally {
      setIsMutating(false)
    }
  }

  const handleCopyModelId = async (model: ModelCatalogItem) => {
    const id = model.routerModelId ?? model.id
    try {
      await navigator.clipboard.writeText(id)
      setStatusMessage({ type: 'success', text: `ID model disalin: ${id}` })
    } catch {
      setStatusMessage({
        type: 'error',
        text: 'Gagal menyalin ID model. Salin secara manual dari detail model.',
      })
    }
  }

  const handleExport = async () => {
    setExporting(true)
    setStatusMessage(null)
    try {
      const document = await exportAdminModelsFn()
      const blob = new Blob([`${JSON.stringify(document, null, 2)}\n`], {
        type: 'application/json',
      })
      const url = URL.createObjectURL(blob)
      const anchor = window.document.createElement('a')
      anchor.href = url
      anchor.download = `zonallm-models-${document.exportedAt.slice(0, 10)}.json`
      anchor.click()
      URL.revokeObjectURL(url)
      setStatusMessage({
        type: 'success',
        text: `Konfigurasi ${document.models.length} model berhasil diekspor.`,
      })
    } catch (error) {
      setStatusMessage({
        type: 'error',
        text: serverErrorMessage(error, 'Gagal mengekspor konfigurasi model.'),
      })
    } finally {
      setExporting(false)
    }
  }

  const handleImportApplied = async (result: ModelImportApplyResult) => {
    const parts = [
      `${result.created} ditambahkan`,
      `${result.updated} diperbarui`,
    ]
    if (result.savedDisabled > 0) {
      parts.push(`${result.savedDisabled} disimpan nonaktif`)
    }
    if (result.skipped > 0) parts.push(`${result.skipped} dilewati`)
    setStatusMessage({
      type: 'success',
      text: `Impor selesai: ${parts.join(', ')}.`,
    })
    setSearch('')
    setDebouncedSearch('')
    setProviderFilter('all')
    setStatusFilter('all')
    setTierFilter('all')
    await fetchList({
      page: 1,
      search: '',
      provider: 'all',
      status: 'all',
      tier: 'all',
      pageSize,
    })
    invalidateRelatedQueries()
  }

  const hasActiveFilters =
    search.trim() !== '' ||
    providerFilter !== 'all' ||
    statusFilter !== 'all' ||
    tierFilter !== 'all'

  const renderRows = () => {
    if (models.length === 0) {
      if (hasActiveFilters) {
        return (
          <AdminTableState
            colSpan={7}
            title="Tidak ada model yang cocok"
            description="Ubah kata kunci pencarian atau hapus filter untuk melihat model lain."
            testId="model-search-empty"
            action={
              <AdminButton variant="secondary" size="sm" onClick={resetFilters}>
                Hapus filter
              </AdminButton>
            }
          />
        )
      }
      return (
        <AdminTableState
          colSpan={7}
          title="Belum ada model terdaftar"
          description="Tambahkan model yang tersedia di 9Router agar dapat dipilih pengguna di workspace."
          testId="model-empty-state"
          action={
            <AdminButton
              variant="primary"
              size="sm"
              data-testid="empty-add-model"
              onClick={openAddDialog}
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
      )
    }

    return models.map((model) => {
      const active = isModelActive(model)
      const reason = getModelDisabledReason(model)
      const upstreamId = model.routerModelId ?? model.id
      const visionState = visionStateOf(model)
      return (
        <TableRow
          key={model.id}
          data-testid={`model-row-${model.id}`}
          data-page={pagination.page}
        >
          <TableCell className="max-w-[300px]">
            <div className="flex items-center gap-2.5">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-admin-border bg-admin-surface">
                <ProviderIcon
                  provider={model.provider}
                  vendor={model.vendor}
                  iconKey={model.iconKey}
                  size={18}
                />
              </span>
              <div className="min-w-0">
                <p
                  className="truncate font-medium text-admin-text"
                  title={model.name}
                >
                  {model.name}
                </p>
                <p
                  className="max-w-[220px] truncate font-mono text-[11px] text-admin-muted"
                  title={upstreamId}
                >
                  {upstreamId}
                </p>
              </div>
            </div>
          </TableCell>
          <TableCell className="whitespace-nowrap">
            <StatusText tone="default">
              {model.vendor || model.provider}
            </StatusText>
          </TableCell>
          <TableCell className="min-w-[132px]">
            <div className="flex flex-col gap-0.5">
              <IntelligenceBars
                index={model.intelligenceIndex}
                labelMode="always"
              />
              {model.intelligenceIndex !== null &&
                model.intelligenceIndex !== undefined && (
                  <span className="text-[11px] text-admin-muted tabular-nums">
                    Index {formatIntelligenceIndex(model.intelligenceIndex)}
                  </span>
                )}
            </div>
          </TableCell>
          <TableCell className="whitespace-nowrap">
            <div className="flex flex-col gap-0.5">
              <StatusText tone="default">{tierLabelOf(model)}</StatusText>
              <span className="text-[11px] text-admin-muted">
                {creditLabelOf(model)}
              </span>
            </div>
          </TableCell>
          <TableCell className="whitespace-nowrap">
            <span className="inline-flex items-center gap-1.5 text-[13px] text-admin-text">
              {visionState === 'supported' ? (
                <HugeiconsIcon
                  icon={EyeIcon}
                  size={14}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              ) : null}
              <span
                className={
                  visionState === 'supported'
                    ? 'text-admin-text'
                    : 'text-admin-muted'
                }
              >
                {visionState === 'auto'
                  ? 'Tergantung model'
                  : visionState === 'supported'
                    ? 'Vision'
                    : visionState === 'unknown'
                      ? 'Belum diketahui'
                      : 'Tanpa vision'}
              </span>
            </span>
          </TableCell>
          <TableCell>
            {active ? (
              <StatusText tone="success">Aktif</StatusText>
            ) : (
              <div className="flex flex-col gap-0.5">
                <StatusText tone="danger">Nonaktif</StatusText>
                {reason && (
                  <span
                    className="max-w-[200px] text-[12px] leading-snug break-words text-admin-muted"
                    title={reason}
                  >
                    {reason}
                  </span>
                )}
              </div>
            )}
          </TableCell>
          <TableCell className="w-[108px] whitespace-nowrap text-right">
            {model.id === RESERVED_MODEL_ID ? (
              <span className="text-[11px] text-admin-muted">Router</span>
            ) : (
              <div className="inline-flex items-center justify-end gap-0.5">
                <button
                  type="button"
                  aria-label={`Edit ${model.name}`}
                  title="Edit model"
                  data-testid={`model-edit-${model.id}`}
                  disabled={isMutating}
                  onClick={() => openEdit(model)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md text-admin-muted transition-colors hover:bg-admin-nav-active hover:text-admin-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-admin-text/25 disabled:opacity-40"
                >
                  <HugeiconsIcon
                    icon={PencilEdit01Icon}
                    size={15}
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </button>
                <button
                  type="button"
                  aria-label={`Salin ID model ${upstreamId}`}
                  title="Salin ID model"
                  data-testid={`model-copy-${model.id}`}
                  disabled={isMutating}
                  onClick={() => void handleCopyModelId(model)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md text-admin-muted transition-colors hover:bg-admin-nav-active hover:text-admin-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-admin-text/25 disabled:opacity-40"
                >
                  <HugeiconsIcon
                    icon={Copy01Icon}
                    size={14}
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </button>
                <AdminRowMenu
                  label={`Aksi lainnya untuk ${model.name}`}
                  testId={`model-actions-${model.id}`}
                  disabled={isMutating}
                >
                  <AdminRowMenuItem
                    data-testid={`model-toggle-${model.id}`}
                    onSelect={() => {
                      if (active) {
                        setDisableTarget(model)
                        setDisabledReason('')
                      } else {
                        void handleUpdateStatus(model, true, null)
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
                    onSelect={() => setArchiveTarget(model)}
                  >
                    <HugeiconsIcon
                      icon={Delete02Icon}
                      size={14}
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    Arsipkan model
                  </AdminRowMenuItem>
                </AdminRowMenu>
              </div>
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
          <>
            <AdminButton
              variant="secondary"
              data-testid="export-models-trigger"
              disabled={exporting || isFetchingList}
              onClick={() => void handleExport()}
            >
              <HugeiconsIcon
                icon={exporting ? Loading03Icon : Download04Icon}
                size={14}
                strokeWidth={1.75}
                className={exporting ? 'animate-spin' : undefined}
                aria-hidden="true"
              />
              Ekspor konfigurasi
            </AdminButton>
            <AdminButton
              variant="secondary"
              data-testid="import-models-trigger"
              onClick={() => setImportOpen(true)}
            >
              <HugeiconsIcon
                icon={Upload04Icon}
                size={14}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              Impor konfigurasi
            </AdminButton>
            <AdminButton
              variant="primary"
              data-testid="add-model-trigger"
              onClick={openAddDialog}
            >
              <HugeiconsIcon
                icon={Add01Icon}
                size={14}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              Tambah model
            </AdminButton>
          </>
        }
      />

      {statusMessage && (
        <AdminNotice
          tone={statusMessage.type === 'success' ? 'success' : 'error'}
          role="status"
          testId="model-status-message"
        >
          {statusMessage.text}
        </AdminNotice>
      )}

      <AdminToolbar>
        <AdminSearchField
          aria-label="Cari model"
          placeholder="Cari nama, provider, atau ID model..."
          data-testid="model-search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="md:max-w-xs"
        />
        <AdminToolbarGroup>
          {isFetchingList && (
            <span className="inline-flex items-center gap-1.5 text-[12px] text-admin-muted">
              <HugeiconsIcon
                icon={Loading03Icon}
                size={13}
                className="animate-spin"
                aria-hidden="true"
              />
              Memuat
            </span>
          )}
          <AdminSelect
            aria-label="Filter provider"
            data-testid="model-provider-filter"
            value={providerFilter}
            onChange={(event) => setProviderFilter(event.target.value)}
          >
            <NativeSelectOption value="all">Semua provider</NativeSelectOption>
            {providers.map((provider) => (
              <NativeSelectOption key={provider} value={provider}>
                {provider}
              </NativeSelectOption>
            ))}
          </AdminSelect>
          <AdminSelect
            aria-label="Filter tier"
            data-testid="model-tier-filter"
            value={tierFilter}
            onChange={(event) => {
              const value = event.target.value
              if (isTierFilter(value)) setTierFilter(value)
            }}
          >
            <NativeSelectOption value="all">Semua tier</NativeSelectOption>
            {MODEL_TIERS.map((tier) => (
              <NativeSelectOption key={tier} value={tier}>
                {modelTierLabel(tier)}
              </NativeSelectOption>
            ))}
          </AdminSelect>
          <AdminSelect
            aria-label="Filter status"
            data-testid="model-status-filter"
            value={statusFilter}
            onChange={(event) => {
              const value = event.target.value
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
        aria-busy={isFetchingList}
        className="overflow-x-auto rounded-lg border border-admin-border"
      >
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Model</TableHead>
              <TableHead>Provider</TableHead>
              <TableHead>Intelligence</TableHead>
              <TableHead>Tier</TableHead>
              <TableHead>Vision</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="w-[108px] text-right">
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
                tier: tierFilter,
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
          if (!open && !addSubmitting && !discoveryLoading) {
            setAddOpen(false)
            resetAddDialog()
          }
        }}
      >
        <DialogShell
          title="Tambah model AI"
          description="Tambahkan model dari 9Router."
          footer={
            <>
              <DialogClose asChild>
                <AdminButton
                  variant="secondary"
                  disabled={addSubmitting || discoveryLoading}
                >
                  Batal
                </AdminButton>
              </DialogClose>
              <AdminButton
                variant="primary"
                data-testid="submit-add-model"
                disabled={addSubmitting || discoveryLoading || !canConfigure}
                onClick={() => void handleAddSubmit()}
              >
                {addSubmitting && (
                  <HugeiconsIcon
                    icon={Loading03Icon}
                    size={14}
                    className="animate-spin"
                    aria-hidden="true"
                  />
                )}
                Tambah model
              </AdminButton>
            </>
          }
        >
          <div className="space-y-4 text-[13px]">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <AdminField
                label="Model ID"
                htmlFor="model-id-input"
                error={discoveryError}
                className="min-w-0 flex-1"
              >
                <AdminInput
                  id="model-id-input"
                  data-testid="model-id-input"
                  value={modelIdInput}
                  onChange={(event) => handleModelIdChange(event.target.value)}
                  disabled={addSubmitting}
                  placeholder="provider/model"
                  className="font-mono text-[12px]"
                  autoComplete="off"
                  spellCheck={false}
                />
              </AdminField>
              <div className="flex shrink-0 flex-wrap gap-2">
                <AdminButton
                  variant="secondary"
                  data-testid="check-model-trigger"
                  onClick={() => void handleCheckModel()}
                  disabled={
                    discoveryLoading ||
                    addSubmitting ||
                    modelIdInput.trim().length === 0
                  }
                  className="h-9 shrink-0"
                >
                  {discoveryLoading && (
                    <HugeiconsIcon
                      icon={Loading03Icon}
                      size={14}
                      className="animate-spin"
                      aria-hidden="true"
                    />
                  )}
                  Periksa model
                </AdminButton>
                <AdminButton
                  variant="secondary"
                  data-testid="probe-discovered-model"
                  disabled={
                    addSubmitting ||
                    addProbeLoading ||
                    discoveryLoading ||
                    modelIdInput.trim().length === 0
                  }
                  onClick={() => void handleProbeDiscovered()}
                  className="h-9 shrink-0"
                >
                  {addProbeLoading ? (
                    <HugeiconsIcon
                      icon={Loading03Icon}
                      size={14}
                      className="animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <HugeiconsIcon
                      icon={PlugSocketIcon}
                      size={14}
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  )}
                  Uji koneksi
                </AdminButton>
              </div>
            </div>

            {discovery && discovery.outcome === 'found' && canConfigure && (
              <div className="space-y-1.5">
                <p
                  data-testid="discovery-success"
                  className="flex items-center gap-1.5 text-[12.5px] text-admin-text"
                >
                  <HugeiconsIcon
                    icon={CheckmarkCircle02Icon}
                    size={15}
                    strokeWidth={1.75}
                    className="shrink-0 text-success"
                    aria-hidden="true"
                  />
                  Model ditemukan di 9Router
                </p>
                {discovery.existing?.reimport && (
                  <p className="text-[12px] text-admin-muted">
                    Model ini sebelumnya diarsipkan. Menyimpan akan memulihkan
                    konfigurasinya dengan ID yang sama.
                  </p>
                )}
              </div>
            )}

            {discovery &&
              discovery.outcome !== 'found' &&
              discovery.modelId === modelIdInput.trim() && (
                <p
                  data-testid="discovery-result"
                  role="alert"
                  className={
                    discovery.outcome === 'already_registered'
                      ? 'flex items-start gap-1.5 text-[12.5px] leading-snug text-admin-text'
                      : 'flex items-start gap-1.5 text-[12.5px] leading-snug text-coral'
                  }
                >
                  {discovery.outcome !== 'already_registered' && (
                    <HugeiconsIcon
                      icon={Alert02Icon}
                      size={15}
                      strokeWidth={1.75}
                      className="mt-0.5 shrink-0"
                      aria-hidden="true"
                    />
                  )}
                  <span>
                    {discovery.message}
                    {discovery.outcome === 'already_registered' &&
                    discovery.existing
                      ? ` (${discovery.existing.displayName} · ${discovery.existing.status === 'active' ? 'Aktif' : 'Nonaktif'}). Gunakan menu Edit pada daftar model.`
                      : ''}
                  </span>
                </p>
              )}

            {addError && (
              <AdminNotice tone="error" role="alert" testId="add-model-error">
                {addError}
              </AdminNotice>
            )}

            {canConfigure && discovery && (
              <ModelConfigForm
                form={addForm}
                onChange={setAddForm}
                errors={addErrors}
                disabled={addSubmitting}
                idPrefix="add"
              />
            )}
          </div>
        </DialogShell>
      </Dialog>

      <Dialog
        open={editTarget !== null}
        onOpenChange={(open) => {
          if (!open && !editSubmitting) {
            setEditTarget(null)
            setEditError(null)
          }
        }}
      >
        {editTarget && (
          <DialogShell
            title="Edit model"
            footer={
              <>
                <DialogClose asChild>
                  <AdminButton variant="secondary" disabled={editSubmitting}>
                    Batal
                  </AdminButton>
                </DialogClose>
                <AdminButton
                  variant="primary"
                  data-testid="submit-edit-model"
                  disabled={editSubmitting}
                  onClick={() => void handleEditSubmit()}
                >
                  {editSubmitting && (
                    <HugeiconsIcon
                      icon={Loading03Icon}
                      size={14}
                      className="animate-spin"
                      aria-hidden="true"
                    />
                  )}
                  Simpan perubahan
                </AdminButton>
              </>
            }
          >
            <div className="space-y-4 text-[13px]">
              {editError && (
                <AdminNotice
                  tone="error"
                  role="alert"
                  testId="edit-model-error"
                >
                  {editError}
                </AdminNotice>
              )}
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <AdminField
                  label="Model ID"
                  htmlFor="edit-model-id"
                  className="min-w-0 flex-1"
                >
                  <AdminInput
                    id="edit-model-id"
                    data-testid="edit-upstream-id"
                    value={editTarget.routerModelId ?? editTarget.id}
                    readOnly
                    aria-readonly="true"
                    className="bg-admin-sidebar font-mono text-[12px]"
                  />
                </AdminField>
                <AdminButton
                  variant="secondary"
                  data-testid="edit-probe-model"
                  disabled={editSubmitting || editProbeLoading}
                  onClick={() => void handleProbeEdit()}
                  className="h-9 shrink-0"
                >
                  {editProbeLoading ? (
                    <HugeiconsIcon
                      icon={Loading03Icon}
                      size={14}
                      className="animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <HugeiconsIcon
                      icon={PlugSocketIcon}
                      size={14}
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  )}
                  Uji koneksi
                </AdminButton>
              </div>
              <ModelConfigForm
                form={editForm}
                onChange={setEditForm}
                errors={editErrors}
                disabled={editSubmitting}
                idPrefix="edit"
              />
            </div>
          </DialogShell>
        )}
      </Dialog>

      <Dialog
        open={archiveTarget !== null}
        onOpenChange={(open) => {
          if (!open && !isMutating) setArchiveTarget(null)
        }}
      >
        <AdminDialogContent className="max-w-md">
          <DialogHeader>
            <AdminDialogTitle>Arsipkan model?</AdminDialogTitle>
            <AdminDialogDescription>
              {archiveTarget?.name} akan diarsipkan dari pilihan model di
              ZonaLLM. Percakapan dan riwayat penggunaan sebelumnya tetap
              tersimpan.
            </AdminDialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <DialogClose asChild>
              <AdminButton variant="secondary" disabled={isMutating}>
                Batal
              </AdminButton>
            </DialogClose>
            <AdminButton
              variant="danger"
              data-testid="confirm-retire-model"
              disabled={isMutating}
              onClick={() => void handleRetireModel()}
            >
              {isMutating && (
                <HugeiconsIcon
                  icon={Loading03Icon}
                  size={14}
                  className="animate-spin"
                  aria-hidden="true"
                />
              )}
              Arsipkan model
            </AdminButton>
          </DialogFooter>
        </AdminDialogContent>
      </Dialog>

      <Dialog
        open={disableTarget !== null}
        onOpenChange={(open) => {
          if (!open && !isMutating) {
            setDisableTarget(null)
            setDisabledReason('')
          }
        }}
      >
        <AdminDialogContent className="max-w-md">
          <DialogHeader>
            <AdminDialogTitle>Nonaktifkan model AI</AdminDialogTitle>
            <AdminDialogDescription>
              Model ini tidak akan dapat dipilih atau dipanggil pengguna di
              workspace selama dinonaktifkan.
            </AdminDialogDescription>
          </DialogHeader>
          {disableTarget && (
            <div className="space-y-4 text-[13px]">
              <div className="flex items-center gap-3 rounded-md border border-admin-border bg-admin-sidebar p-3">
                <ProviderIcon
                  provider={disableTarget.provider}
                  vendor={disableTarget.vendor}
                  iconKey={disableTarget.iconKey}
                  size={20}
                />
                <div className="min-w-0">
                  <p className="font-medium text-admin-text">
                    {disableTarget.name}
                  </p>
                  <p className="truncate font-mono text-[11px] text-admin-muted">
                    {disableTarget.routerModelId ?? disableTarget.id}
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
                  onChange={(event) => setDisabledReason(event.target.value)}
                  rows={3}
                />
              </AdminField>
            </div>
          )}
          <DialogFooter className="gap-2">
            <DialogClose asChild>
              <AdminButton variant="secondary" disabled={isMutating}>
                Batal
              </AdminButton>
            </DialogClose>
            <AdminButton
              variant="danger"
              disabled={isMutating}
              onClick={() => {
                if (disableTarget) {
                  void handleUpdateStatus(
                    disableTarget,
                    false,
                    disabledReason.trim() ? disabledReason.trim() : null,
                  )
                }
              }}
            >
              {isMutating && (
                <HugeiconsIcon
                  icon={Loading03Icon}
                  size={14}
                  className="animate-spin"
                  aria-hidden="true"
                />
              )}
              Nonaktifkan model
            </AdminButton>
          </DialogFooter>
        </AdminDialogContent>
      </Dialog>

      <ModelImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        onApplied={handleImportApplied}
      />
      {connectionToast && (
        <Toast
          key={connectionToast.id}
          tone={connectionToast.tone}
          title={connectionToast.title}
          message={connectionToast.message}
          detail={connectionToast.detail}
          testId="connection-test-toast"
          onClose={() => setConnectionToast(null)}
        />
      )}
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
