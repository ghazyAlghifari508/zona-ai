import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import type {
  AdminModelListItem,
  AdminModelListResponse,
} from '../../src/lib/admin/model-list-contract'
import {
  AdminModelsView,
  type ModelCatalogItem,
  type ModelSettingItem,
} from '../../src/routes/admin/models'
import { getAdminModelsFn } from '../../src/server/functions/admin-models'

const discover = vi.fn()
const importModel = vi.fn()
const updateModel = vi.fn()
const probeModel = vi.fn()
const retireModel = vi.fn()
const exportModels = vi.fn()
const previewImport = vi.fn()
const applyImport = vi.fn()

vi.mock('../../src/server/functions/admin-models', () => ({
  getModelSettingsFn: vi.fn(),
  getAdminModelsFn: vi.fn(),
  checkModelDiscoveryFn: (...args: unknown[]) => discover(...args),
  importAdminModelFn: (...args: unknown[]) => importModel(...args),
  updateAdminModelFn: (...args: unknown[]) => updateModel(...args),
  probeAdminModelFn: (...args: unknown[]) => probeModel(...args),
  retireAdminModelFn: (...args: unknown[]) => retireModel(...args),
  updateModelAvailabilityFn: vi.fn(),
  exportAdminModelsFn: (...args: unknown[]) => exportModels(...args),
  previewModelImportFn: (...args: unknown[]) => previewImport(...args),
  applyModelImportFn: (...args: unknown[]) => applyImport(...args),
}))

const activeModel: ModelCatalogItem = {
  id: 'cx/gpt-5.6-sol',
  name: 'GPT 5.6 Sol',
  provider: 'codex',
  vendor: 'OpenAI',
  cost: 4,
  contextWindow: 200_000,
  evaluationStatus: 'legacy',
  status: 'active',
  description: 'Legacy route',
  intelligenceIndex: 45.5,
  accessMode: 'auto',
  accessClass: 'premium',
  modelTier: 'premium',
  creditTier: 'balanced',
  capabilityStatus: {
    text: 'supported',
    vision: 'supported',
    reasoning: 'supported',
    tools: 'supported',
    structuredOutput: 'supported',
    files: 'supported',
  },
}

const pendingModel: ModelCatalogItem = {
  id: 'custom/route:free',
  name: 'Custom Route',
  provider: 'custom',
  vendor: 'Custom',
  cost: null,
  contextWindow: null,
  evaluationStatus: 'pending',
  status: 'active',
  intelligenceIndex: null,
  accessMode: 'auto',
  accessClass: null,
  creditTier: 'balanced',
  capabilityStatus: {
    text: 'supported',
    vision: 'unknown',
    reasoning: 'unknown',
    tools: 'unknown',
    structuredOutput: 'unknown',
    files: 'unknown',
  },
}

const settings: ModelSettingItem[] = [
  { modelId: activeModel.id, isActive: true, disabledReason: null },
]

function toListItem(model: ModelCatalogItem): AdminModelListItem {
  return {
    id: model.id,
    routerModelId: model.id,
    displayName: model.name,
    provider: model.provider,
    vendor: model.vendor ?? 'Unknown',
    description: model.description ?? '',
    intelligenceLevel: 2,
    intelligenceScore: 2,
    intelligenceIndex: model.intelligenceIndex ?? null,
    intelligenceBars: model.intelligenceBars ?? null,
    modelTier: model.modelTier ?? null,
    confidence: 'medium',
    iconKey: model.iconKey ?? null,
    benchmark: model.benchmark ?? {
      sourceUrl: null,
      version: null,
      verifiedAt: null,
    },
    accessMode: model.accessMode ?? 'standard',
    accessClass: model.accessClass ?? 'standard',
    creditCost: model.cost,
    creditTier: model.creditTier ?? 'balanced',
    capabilities: model.capabilities ?? {
      text: true,
      vision: model.visionStatus === 'supported',
      files: false,
      tools: false,
      reasoning: false,
      structuredOutput: true,
    },
    capabilityStatus: model.capabilityStatus ?? {
      text: 'supported',
      vision: model.visionStatus === 'supported' ? 'supported' : 'unknown',
      reasoning: 'unknown',
      tools: 'unknown',
      structuredOutput: 'unknown',
      files: 'unknown',
    },
    searchAliases: [],
    aliasIds: [],
    evaluationStatus: model.evaluationStatus ?? 'pending',
    visionStatus: model.visionStatus ?? 'unverified',
    isDefault: false,
    isActive: model.isActive ?? true,
    status: model.status ?? 'active',
    disabledReason: null,
    metadata: {
      contextWindow: model.contextWindow,
      maxOutput: null,
      pricing: null,
      category: 'general',
      speedClass: 'medium',
    },
    lastCheckedAt: model.lastCheckedAt ?? null,
  }
}

function makeResponse(
  items: ModelCatalogItem[] = [activeModel, pendingModel],
  overrides: Partial<AdminModelListResponse['pagination']> = {},
): AdminModelListResponse {
  return {
    items: items.map(toListItem),
    pagination: {
      page: 1,
      pageSize: 10,
      total: items.length,
      totalPages: 1,
      start: items.length === 0 ? 0 : 1,
      end: items.length,
      ...overrides,
    },
    providers: ['codex', 'custom', 'OpenAI', 'Custom'],
  }
}

const callSchema = z.object({ data: z.record(z.string(), z.unknown()) })

function calledData(mock: {
  mock: { calls: unknown[][] }
}): Record<string, unknown> {
  return callSchema.parse(mock.mock.calls[0]?.[0]).data
}

function renderView(response = makeResponse()) {
  vi.mocked(getAdminModelsFn).mockResolvedValue(response)
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <AdminModelsView initialData={response} initialSettings={settings} />
    </QueryClientProvider>,
  )
}

function openActions(modelId: string) {
  const trigger = screen.getByTestId(`model-actions-${modelId}`)
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false })
  fireEvent.click(trigger)
}

const probeResponse = {
  modelId: 'custom/route:free',
  outcome: 'valid',
  listed: true,
  httpStatus: 200,
  durationMs: 12,
  identityModel: 'custom/route:free',
  provider: 'custom',
  provenanceVerified: true,
  message: 'Koneksi berhasil.',
  checkedAt: '2026-11-23T00:00:00.000Z',
}

describe('Admin model management actions', () => {
  beforeEach(() => {
    discover.mockReset().mockResolvedValue({
      outcome: 'found',
      modelId: 'custom/route:free',
      message: 'Model ditemukan di 9Router.',
      suggestion: {
        displayName: 'Discovered Route',
        label: null,
        provider: 'custom',
        vendor: 'Custom',
        iconKey: null,
        contextWindow: 128_000,
        maxOutput: null,
      },
      existing: null,
      checkedAt: '2026-11-23T00:00:00.000Z',
    })
    importModel.mockReset().mockResolvedValue({ success: true })
    updateModel.mockReset().mockResolvedValue({ success: true })
    probeModel.mockReset().mockResolvedValue(probeResponse)
    retireModel.mockReset().mockResolvedValue({ success: true })
    exportModels.mockReset().mockResolvedValue({
      format: 'zonallm-models',
      version: 1,
      exportedAt: '2026-11-23T00:00:00.000Z',
      models: [],
    })
  })

  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('checks the exact route and imports canonical configuration', async () => {
    renderView()

    fireEvent.click(screen.getByTestId('add-model-trigger'))
    fireEvent.change(screen.getByLabelText('Model ID'), {
      target: { value: ' custom/route:free ' },
    })
    fireEvent.click(screen.getByTestId('check-model-trigger'))

    await waitFor(() => {
      expect(screen.getByTestId('discovery-success')).toBeTruthy()
    })
    expect(calledData(discover).modelId).toBe('custom/route:free')
    expect(probeModel).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Nama model')).toHaveProperty(
      'value',
      'Discovered Route',
    )
    expect(screen.getByLabelText('Provider')).toHaveProperty('value', 'Custom')
    expect(screen.getByTestId('add-activation-blockers').textContent).toContain(
      'Isi Intelligence Index',
    )
    expect(screen.queryByTestId('add-capability-tools')).toBeNull()
    expect(screen.queryByTestId('add-capability-structuredOutput')).toBeNull()
    expect(screen.queryByTestId('add-credit-cost')).toBeNull()
    expect(screen.queryByTestId('add-benchmark-url')).toBeNull()
    expect(screen.queryByTestId('add-access-auto')).toBeNull()
    expect(screen.getByTestId('add-capability-vision')).toBeTruthy()
    expect(screen.getByTestId('add-capability-reasoning')).toBeTruthy()
    expect(screen.getByTestId('add-capability-text')).toBeTruthy()

    fireEvent.change(screen.getByTestId('add-intelligence-index'), {
      target: { value: '35' },
    })
    expect(
      screen.getByTestId('add-intelligence-preview').textContent,
    ).toContain('3 dari 4 bar')
    expect(
      screen.getByTestId('add-intelligence-preview').textContent,
    ).toContain('Advanced')
    expect(
      screen.getByTestId('add-intelligence-preview').textContent,
    ).toContain('10 kredit')
    expect(
      screen.getByTestId('add-intelligence-preview').textContent,
    ).toContain('Semua paket')

    fireEvent.change(screen.getByTestId('add-intelligence-index'), {
      target: { value: '48.5' },
    })
    expect(
      screen.getByTestId('add-intelligence-preview').textContent,
    ).toContain('4 dari 4 bar')
    expect(
      screen.getByTestId('add-intelligence-preview').textContent,
    ).toContain('Premium')
    expect(
      screen.getByTestId('add-intelligence-preview').textContent,
    ).toContain('20 kredit')
    expect(
      screen.getByTestId('add-intelligence-preview').textContent,
    ).toContain('Pro dan Ultra')

    fireEvent.change(screen.getByLabelText('Nama model'), {
      target: { value: 'Custom Route' },
    })
    fireEvent.click(screen.getByTestId('submit-add-model'))

    await waitFor(() => expect(importModel).toHaveBeenCalledTimes(1))
    const payload = calledData(importModel)
    expect(payload).toMatchObject({
      modelId: 'custom/route:free',
      displayName: 'Custom Route',
      vendor: 'Custom',
      provider: 'custom',
      contextWindow: 128_000,
      maxOutput: null,
      intelligenceIndex: 48.5,
      isActive: true,
    })
    expect(payload).not.toHaveProperty('accessMode')
    expect(payload).not.toHaveProperty('creditCost')
    expect(payload.capabilities).toEqual({
      text: 'supported',
      vision: 'unknown',
      reasoning: 'unknown',
      tools: 'unknown',
      structuredOutput: 'unknown',
      files: 'unknown',
    })
    expect(payload).not.toHaveProperty('intelligenceScore')
  })

  it('keeps input and reports duplicate rejection', async () => {
    discover.mockResolvedValueOnce({
      outcome: 'found',
      modelId: 'cx/deepseek-chat',
      message: 'Model ditemukan di 9Router.',
      suggestion: {
        displayName: 'DeepSeek Chat',
        label: null,
        provider: 'cx',
        vendor: null,
        iconKey: null,
        contextWindow: null,
        maxOutput: null,
      },
      existing: null,
      checkedAt: '2026-11-23T00:00:00.000Z',
    })
    importModel.mockRejectedValueOnce(new Error('Route model sudah terdaftar'))
    renderView()

    fireEvent.click(screen.getByTestId('add-model-trigger'))
    fireEvent.change(screen.getByLabelText('Model ID'), {
      target: { value: 'cx/deepseek-chat' },
    })
    fireEvent.click(screen.getByTestId('check-model-trigger'))
    await waitFor(() => screen.getByTestId('discovery-success'))

    fireEvent.change(screen.getByLabelText('Nama model'), {
      target: { value: 'DeepSeek' },
    })
    fireEvent.change(screen.getByLabelText('Provider'), {
      target: { value: 'DeepSeek' },
    })
    fireEvent.change(screen.getByTestId('add-intelligence-index'), {
      target: { value: '25' },
    })
    fireEvent.click(screen.getByTestId('submit-add-model'))

    await waitFor(() => {
      expect(screen.getByTestId('add-model-error').textContent).toContain(
        'sudah terdaftar',
      )
    })
    expect(screen.getByLabelText('Model ID')).toHaveProperty(
      'value',
      'cx/deepseek-chat',
    )
  })

  it('routes edit, probe and archive actions to their handlers', async () => {
    renderView()

    fireEvent.click(screen.getByTestId(`model-edit-${activeModel.id}`))

    await waitFor(() => {
      expect(screen.getByTestId('edit-display-name')).toBeTruthy()
    })
    fireEvent.click(screen.getByTestId('submit-edit-model'))
    await waitFor(() => expect(updateModel).toHaveBeenCalledTimes(1))
    expect(calledData(updateModel).modelId).toBe(activeModel.id)

    openActions(activeModel.id)
    fireEvent.click(screen.getByTestId(`model-probe-${activeModel.id}`))
    await waitFor(() => expect(probeModel).toHaveBeenCalledTimes(1))

    openActions(activeModel.id)
    fireEvent.click(screen.getByTestId(`model-delete-${activeModel.id}`))
    await waitFor(() => {
      expect(screen.getByTestId('confirm-retire-model')).toBeTruthy()
    })
    fireEvent.click(screen.getByTestId('confirm-retire-model'))
    await waitFor(() => expect(retireModel).toHaveBeenCalledTimes(1))
    expect(calledData(retireModel).modelId).toBe(activeModel.id)
  })

  it('saves a changed provider icon from the edit modal', async () => {
    renderView()

    fireEvent.click(screen.getByTestId(`model-edit-${activeModel.id}`))
    await waitFor(() => {
      expect(screen.getByTestId('edit-display-name')).toBeTruthy()
    })

    const iconOption = screen.getByRole('button', {
      name: /Anthropic Claude/,
    })
    fireEvent.click(iconOption)
    expect(iconOption.getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(screen.getByTestId('submit-edit-model'))
    await waitFor(() => expect(updateModel).toHaveBeenCalledTimes(1))
    expect(calledData(updateModel)).toMatchObject({
      modelId: activeModel.id,
      iconKey: 'anthropic',
    })
    await waitFor(() => {
      expect(screen.queryByTestId('edit-display-name')).toBeNull()
    })
  })

  it('names vision support on the model row', () => {
    const visionModel: ModelCatalogItem = {
      ...activeModel,
      id: 'cx/vision-route',
      name: 'Vision Route',
    }
    renderView(makeResponse([visionModel]))

    const row = screen.getByTestId(`model-row-${visionModel.id}`)

    expect(within(row).getByText('Vision')).toBeTruthy()
  })

  it('keeps unknown vision capability distinct from supported', () => {
    const unverifiedModel: ModelCatalogItem = {
      ...activeModel,
      id: 'cx/unverified-route',
      name: 'Unverified Route',
      visionStatus: 'unverified',
      capabilityStatus: {
        text: 'supported',
        vision: 'unknown',
        reasoning: 'unknown',
        tools: 'unknown',
        structuredOutput: 'unknown',
        files: 'unknown',
      },
    }
    renderView(makeResponse([unverifiedModel]))

    const row = screen.getByTestId(`model-row-${unverifiedModel.id}`)

    expect(within(row).getByText('Belum diketahui')).toBeTruthy()
    expect(within(row).queryByText('Vision')).toBeNull()
  })

  it('describes the virtual auto router by the model it routes to', () => {
    const autoModel: ModelCatalogItem = {
      ...activeModel,
      id: 'auto',
      name: 'Auto',
    }
    renderView(makeResponse([autoModel]))

    const row = screen.getByTestId(`model-row-${autoModel.id}`)

    expect(within(row).getByText('Tergantung model')).toBeTruthy()
    expect(within(row).queryByText('Tidak lolos uji')).toBeNull()
  })

  it('shows availability and edit actions for admin-configured models', () => {
    renderView()
    expect(
      screen.getByTestId(`model-row-${pendingModel.id}`).textContent,
    ).not.toContain('Belum dievaluasi')
    openActions(pendingModel.id)
    expect(screen.getByTestId(`model-toggle-${pendingModel.id}`)).toBeTruthy()
    expect(screen.getByTestId(`model-edit-${pendingModel.id}`)).toBeTruthy()
  })

  it('shows contextual discovery failures without revealing a configuration form', async () => {
    discover.mockResolvedValueOnce({
      outcome: 'auth_failure',
      modelId: 'custom/route:free',
      message: 'Autentikasi ke 9Router gagal. Periksa kredensial server.',
      suggestion: null,
      existing: null,
      checkedAt: '2026-11-23T00:00:00.000Z',
    })
    renderView()
    fireEvent.click(screen.getByTestId('add-model-trigger'))
    fireEvent.change(screen.getByLabelText('Model ID'), {
      target: { value: 'custom/route:free' },
    })
    fireEvent.click(screen.getByTestId('check-model-trigger'))

    await waitFor(() => {
      expect(screen.getByTestId('discovery-result').textContent).toContain(
        'Autentikasi ke 9Router gagal',
      )
    })
    expect(screen.queryByTestId('discovery-success')).toBeNull()
    expect(screen.queryByTestId('add-display-name')).toBeNull()

    fireEvent.click(screen.getByTestId('check-model-trigger'))
    await waitFor(() => {
      expect(screen.getByTestId('discovery-success')).toBeTruthy()
    })
  })

  it('invalidates a previous discovery when the model ID changes and ignores stale responses', async () => {
    const stale = Promise.withResolvers<Awaited<ReturnType<typeof discover>>>()
    discover.mockReturnValueOnce(stale.promise)
    renderView()
    fireEvent.click(screen.getByTestId('add-model-trigger'))
    fireEvent.change(screen.getByLabelText('Model ID'), {
      target: { value: 'custom/old:free' },
    })
    fireEvent.click(screen.getByTestId('check-model-trigger'))
    fireEvent.change(screen.getByLabelText('Model ID'), {
      target: { value: 'custom/new:free' },
    })
    stale.resolve({
      outcome: 'found',
      modelId: 'custom/old:free',
      message: 'Model ditemukan di 9Router.',
      suggestion: {
        displayName: 'Old Route',
        label: null,
        provider: 'custom',
        vendor: 'Custom',
        iconKey: null,
        contextWindow: null,
        maxOutput: null,
      },
      existing: null,
      checkedAt: '2026-11-23T00:00:00.000Z',
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(screen.queryByTestId('discovery-success')).toBeNull()
    expect(screen.queryByTestId('add-display-name')).toBeNull()

    discover.mockResolvedValueOnce({
      outcome: 'found',
      modelId: 'custom/route:free',
      message: 'Model ditemukan di 9Router.',
      suggestion: {
        displayName: 'Discovered Route',
        label: null,
        provider: 'custom',
        vendor: 'Custom',
        iconKey: null,
        contextWindow: null,
        maxOutput: null,
      },
      existing: null,
      checkedAt: '2026-11-23T00:00:00.000Z',
    })
    fireEvent.change(screen.getByLabelText('Model ID'), {
      target: { value: ' custom/route:free ' },
    })
    fireEvent.click(screen.getByTestId('check-model-trigger'))
    await waitFor(() => screen.getByTestId('discovery-success'))
  })

  it('exports configuration through the authorized server operation', async () => {
    const createObjectURL = vi
      .spyOn(URL, 'createObjectURL')
      .mockReturnValue('blob:model-export')
    const revokeObjectURL = vi
      .spyOn(URL, 'revokeObjectURL')
      .mockImplementation(() => undefined)
    const anchorClick = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined)
    renderView()
    fireEvent.click(screen.getByTestId('export-models-trigger'))
    await waitFor(() => expect(exportModels).toHaveBeenCalledTimes(1))
    expect(createObjectURL).toHaveBeenCalledTimes(1)
    expect(anchorClick).toHaveBeenCalledTimes(1)
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:model-export')
    expect(screen.getByTestId('model-status-message').textContent).toContain(
      'berhasil diekspor',
    )
  })

  it('previews and applies an imported configuration without a page reload', async () => {
    const content = JSON.stringify({ models: [] })
    previewImport.mockResolvedValueOnce({
      format: 'zonallm-models',
      version: 1,
      exportedAt: '2026-11-23T00:00:00.000Z',
      discovery: { status: 'ok', kind: null, message: null },
      counts: {
        total: 1,
        create: 1,
        update: 0,
        unchanged: 0,
        unavailable: 0,
        blockedActivation: 0,
      },
      records: [
        {
          upstreamModelId: 'custom/new:free',
          displayName: 'New Route',
          vendor: 'Custom',
          provider: 'custom',
          iconKey: null,
          enabled: true,
          action: 'create',
          changes: [],
          availability: 'available',
          availabilityMessage: null,
          willEnable: true,
          willSaveDisabled: false,
        },
      ],
    })
    applyImport.mockResolvedValueOnce({
      created: 1,
      updated: 0,
      unchanged: 0,
      skipped: 0,
      savedDisabled: 0,
      total: 1,
    })
    renderView()
    fireEvent.click(screen.getByTestId('import-models-trigger'))
    const file = new File([content], 'zonallm-models.json', {
      type: 'application/json',
    })
    Object.defineProperty(file, 'text', {
      value: async () => content,
    })
    fireEvent.change(screen.getByTestId('model-import-file'), {
      target: { files: [file] },
    })
    await waitFor(() => {
      expect(screen.getByTestId('model-import-summary').textContent).toContain(
        '1 model · 1 baru',
      )
    })
    fireEvent.click(screen.getByTestId('model-import-apply'))
    await waitFor(() => expect(applyImport).toHaveBeenCalledTimes(1))
    expect(calledData(applyImport)).toMatchObject({
      content,
      mode: 'add_missing',
      allowDisabledFallback: false,
    })
    await waitFor(() =>
      expect(screen.getByTestId('model-status-message').textContent).toContain(
        'Impor selesai: 1 ditambahkan',
      ),
    )
  })

  it('blocks apply when import preview contains invalid or conflicting records', async () => {
    const content = JSON.stringify({ models: [] })
    previewImport.mockResolvedValueOnce({
      format: 'zonallm-models',
      version: 1,
      exportedAt: '2026-11-23T00:00:00.000Z',
      discovery: { status: 'ok', kind: null, message: null },
      counts: {
        total: 2,
        create: 0,
        update: 0,
        unchanged: 0,
        unavailable: 0,
        blockedActivation: 0,
        invalid: 1,
        conflict: 2,
      },
      records: [],
      invalidRecords: [
        {
          index: 2,
          upstreamModelId: 'bad route',
          message:
            'Record tidak valid (upstreamModelId: ID model tidak valid).',
        },
      ],
      conflicts: [
        {
          upstreamModelId: 'custom/new:free',
          indices: [1, 3],
          message: 'ID model duplikat dalam dokumen impor.',
        },
      ],
    })
    renderView()
    fireEvent.click(screen.getByTestId('import-models-trigger'))
    const file = new File([content], 'zonallm-models.json', {
      type: 'application/json',
    })
    Object.defineProperty(file, 'text', {
      value: async () => content,
    })
    fireEvent.change(screen.getByTestId('model-import-file'), {
      target: { files: [file] },
    })
    await waitFor(() =>
      expect(screen.getByTestId('model-import-invalid-warning')).toBeTruthy(),
    )
    expect(
      screen.getByTestId('model-import-conflict-warning').textContent,
    ).toContain('2 record berkonflik')
    expect(
      screen.getByTestId('model-import-invalid-records').textContent,
    ).toContain('Baris 2')
    expect(screen.getByTestId('model-import-conflicts').textContent).toContain(
      'baris 1, 3',
    )
    expect(
      (screen.getByTestId('model-import-apply') as HTMLButtonElement).disabled,
    ).toBe(true)
    expect(applyImport).not.toHaveBeenCalled()
  })

  it('runs connection tests from the Model ID action with toast feedback and no save', async () => {
    const gate = Promise.withResolvers<typeof probeResponse>()
    probeModel.mockReturnValueOnce(gate.promise)
    renderView()
    fireEvent.click(screen.getByTestId('add-model-trigger'))
    fireEvent.change(screen.getByLabelText('Model ID'), {
      target: { value: 'custom/route:free' },
    })
    const probeButton = screen.getByTestId('probe-discovered-model')
    fireEvent.click(probeButton)
    fireEvent.click(probeButton)
    await waitFor(() => expect(probeModel).toHaveBeenCalledTimes(1))
    expect(calledData(probeModel).modelId).toBe('custom/route:free')
    expect((probeButton as HTMLButtonElement).disabled).toBe(true)

    gate.resolve(probeResponse)
    await waitFor(() =>
      expect(screen.getByTestId('connection-test-toast').textContent).toContain(
        'Koneksi berhasil',
      ),
    )
    expect(screen.getByTestId('connection-test-toast').textContent).toContain(
      'Model berhasil merespons.',
    )
    expect(importModel).not.toHaveBeenCalled()
    fireEvent.click(screen.getByLabelText('Tutup notifikasi'))

    probeModel.mockResolvedValueOnce({
      ...probeResponse,
      outcome: 'auth_failure',
      httpStatus: 401,
      identityModel: null,
      provenanceVerified: false,
      message: 'Autentikasi gateway ditolak. Periksa kredensial server.',
    })
    fireEvent.click(screen.getByTestId('probe-discovered-model'))
    await waitFor(() =>
      expect(screen.getByTestId('connection-test-toast').textContent).toContain(
        'Koneksi gagal',
      ),
    )
    expect(screen.getByTestId('connection-test-toast').textContent).toContain(
      'Model tidak dapat merespons.',
    )
    expect(screen.getByTestId('connection-test-toast').textContent).toContain(
      'Autentikasi gateway ditolak',
    )
  })

  it('runs connection tests from the Edit modal without saving changes', async () => {
    renderView()
    fireEvent.click(screen.getByTestId(`model-edit-${activeModel.id}`))
    await waitFor(() => screen.getByTestId('edit-display-name'))
    fireEvent.click(screen.getByTestId('edit-probe-model'))
    await waitFor(() => expect(probeModel).toHaveBeenCalledTimes(1))
    await waitFor(() =>
      expect(screen.getByTestId('connection-test-toast').textContent).toContain(
        'Koneksi berhasil',
      ),
    )
    expect(updateModel).not.toHaveBeenCalled()
  })

  it('disables controls while a mutation is pending', async () => {
    const gate = Promise.withResolvers<void>()
    probeModel.mockReturnValueOnce(gate.promise)

    renderView()
    openActions(activeModel.id)
    fireEvent.click(screen.getByTestId(`model-probe-${activeModel.id}`))

    await waitFor(() => {
      expect(
        (
          screen.getByTestId(
            `model-actions-${activeModel.id}`,
          ) as HTMLButtonElement
        ).disabled,
      ).toBe(true)
    })
    gate.resolve()
  })
})

function lastCalledData(): Record<string, unknown> {
  const calls = vi.mocked(getAdminModelsFn).mock.calls
  return callSchema.parse(calls[calls.length - 1]?.[0]).data
}

describe('Admin model list pagination', () => {
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('resets page to one when search changes', async () => {
    renderView(
      makeResponse([activeModel], {
        page: 2,
        pageSize: 10,
        total: 25,
        totalPages: 3,
        start: 11,
        end: 20,
      }),
    )

    fireEvent.change(screen.getByLabelText('Cari model'), {
      target: { value: 'sol' },
    })

    await waitFor(
      () => {
        expect(lastCalledData()).toMatchObject({ page: 1, search: 'sol' })
      },
      { timeout: 1500 },
    )
  })

  it('resets page to one when page size, provider, or status changes', async () => {
    renderView(
      makeResponse([activeModel], {
        page: 3,
        total: 25,
        totalPages: 3,
        start: 21,
        end: 25,
      }),
    )

    fireEvent.change(screen.getByTestId('model-page-size'), {
      target: { value: '20' },
    })
    await waitFor(() =>
      expect(lastCalledData()).toMatchObject({ page: 1, pageSize: 20 }),
    )

    fireEvent.change(screen.getByTestId('model-provider-filter'), {
      target: { value: 'codex' },
    })
    await waitFor(() =>
      expect(lastCalledData()).toMatchObject({
        page: 1,
        provider: 'codex',
        pageSize: 20,
      }),
    )

    fireEvent.change(screen.getByTestId('model-status-filter'), {
      target: { value: 'inactive' },
    })
    await waitFor(() =>
      expect(lastCalledData()).toMatchObject({
        page: 1,
        provider: 'codex',
        status: 'inactive',
        pageSize: 20,
      }),
    )
  })

  it('requests the next page and disables next on the last page', async () => {
    renderView(
      makeResponse([activeModel], {
        page: 2,
        total: 25,
        totalPages: 3,
        start: 11,
        end: 20,
      }),
    )
    vi.mocked(getAdminModelsFn).mockResolvedValue(
      makeResponse([activeModel], {
        page: 3,
        total: 25,
        totalPages: 3,
        start: 21,
        end: 25,
      }),
    )

    fireEvent.click(screen.getByRole('button', { name: 'Berikutnya' }))
    await waitFor(() =>
      expect(lastCalledData()).toMatchObject({ page: 3, pageSize: 10 }),
    )
    await waitFor(() =>
      expect(
        (
          screen.getByRole('button', {
            name: 'Berikutnya',
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(true),
    )
  })
  it('keeps the loaded page label while the next request is pending', async () => {
    const gate = Promise.withResolvers<AdminModelListResponse>()
    renderView(
      makeResponse([activeModel], {
        page: 1,
        total: 20,
        totalPages: 2,
        start: 1,
        end: 10,
      }),
    )
    vi.mocked(getAdminModelsFn).mockReturnValueOnce(gate.promise)

    fireEvent.click(screen.getByRole('button', { name: 'Berikutnya' }))
    expect(screen.getByText('Halaman 1 dari 2')).toBeDefined()
    expect(
      screen
        .getByTestId(`model-row-${activeModel.id}`)
        .getAttribute('data-page'),
    ).toBe('1')

    gate.resolve(
      makeResponse([pendingModel], {
        page: 2,
        total: 20,
        totalPages: 2,
        start: 11,
        end: 20,
      }),
    )
    await waitFor(() =>
      expect(screen.getByText('Halaman 2 dari 2')).toBeDefined(),
    )
  })

  it('ignores a late response from an older filter request', async () => {
    const slow = Promise.withResolvers<AdminModelListResponse>()
    const fast = Promise.withResolvers<AdminModelListResponse>()
    renderView()
    vi.mocked(getAdminModelsFn).mockImplementation((arg) => {
      const data = callSchema.parse(arg).data
      return data.provider === 'codex' ? slow.promise : fast.promise
    })
    fireEvent.change(screen.getByTestId('model-provider-filter'), {
      target: { value: 'codex' },
    })
    fireEvent.change(screen.getByTestId('model-provider-filter'), {
      target: { value: 'custom' },
    })
    fast.resolve(makeResponse([pendingModel]))
    await waitFor(() => {
      expect(screen.queryByTestId(`model-row-${activeModel.id}`)).toBeNull()
      expect(screen.getByTestId(`model-row-${pendingModel.id}`)).toBeDefined()
    })

    slow.resolve(makeResponse([activeModel]))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(screen.queryByTestId(`model-row-${activeModel.id}`)).toBeNull()
    expect(screen.getByTestId(`model-row-${pendingModel.id}`)).toBeDefined()
  })

  it('shows an honest empty state without impossible page labels', () => {
    renderView(
      makeResponse([], {
        page: 1,
        total: 0,
        totalPages: 0,
        start: 0,
        end: 0,
      }),
    )

    expect(screen.getByText('Belum ada model terdaftar')).toBeDefined()
    expect(screen.getByTestId('model-empty-state')).toBeDefined()
    expect(screen.queryByText('Halaman 1 dari 0')).toBeNull()
    expect(
      (screen.getByRole('button', { name: 'Berikutnya' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true)
  })

  it('keeps the last valid list on error and retries explicitly', async () => {
    renderView(
      makeResponse([activeModel], {
        page: 1,
        total: 12,
        totalPages: 2,
        start: 1,
        end: 10,
      }),
    )
    vi.mocked(getAdminModelsFn).mockRejectedValueOnce(
      new Error('jaringan gagal'),
    )

    fireEvent.click(screen.getByRole('button', { name: 'Berikutnya' }))
    await waitFor(() => {
      expect(screen.getByTestId('model-list-error').textContent).toContain(
        'jaringan gagal',
      )
    })
    expect(screen.getByTestId(`model-row-${activeModel.id}`)).toBeDefined()
    expect(
      screen
        .getByTestId(`model-row-${activeModel.id}`)
        .getAttribute('data-page'),
    ).toBe('1')

    fireEvent.click(screen.getByTestId('model-list-retry'))
    await waitFor(() => {
      expect(screen.queryByTestId('model-list-error')).toBeNull()
    })
  })

  it('refetches once after retiring the last row and accepts the server clamp', async () => {
    retireModel.mockResolvedValueOnce({ success: true })
    renderView(
      makeResponse([activeModel], {
        page: 2,
        total: 11,
        totalPages: 2,
        start: 11,
        end: 11,
      }),
    )
    vi.mocked(getAdminModelsFn).mockResolvedValueOnce(
      makeResponse([activeModel], {
        page: 1,
        total: 10,
        totalPages: 1,
        start: 1,
        end: 10,
      }),
    )

    openActions(activeModel.id)
    fireEvent.click(screen.getByTestId(`model-delete-${activeModel.id}`))
    await waitFor(() => {
      expect(screen.getByTestId('confirm-retire-model')).toBeTruthy()
    })
    fireEvent.click(screen.getByTestId('confirm-retire-model'))

    await waitFor(() => {
      expect(screen.getByText('Halaman 1 dari 1')).toBeDefined()
    })
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(vi.mocked(getAdminModelsFn).mock.calls).toHaveLength(1)
  })
})
