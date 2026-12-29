import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ModelSelector } from '../../src/components/chat/ModelSelector'
import type { ModelCatalogEntry } from '../../src/lib/models/types'

const deepSeekCor: ModelCatalogEntry = {
  id: 'cor-prod/deepseek-v4-1-flash-1017',
  displayName: 'DeepSeek V4.1 Flash',
  provider: 'custom',
  vendor: 'DeepSeek',
  intelligenceLevel: 4,
  intelligenceScore: 90,
  intelligenceIndex: 45.5,
  intelligenceBars: 4,
  confidence: 'high',
  description: '',
  isDefault: false,
  creditTier: 'premium',
  accessMode: 'auto',
  accessClass: 'premium',
  creditCost: 15,
  capabilities: {
    text: true,
    vision: false,
    files: true,
    tools: true,
    reasoning: true,
    structuredOutput: true,
  },
  capabilityStatus: {
    text: 'supported',
    vision: 'unsupported',
    reasoning: 'supported',
    tools: 'supported',
    structuredOutput: 'supported',
    files: 'supported',
  },
  isActive: true,
  evaluationStatus: 'verified',
  visionStatus: 'unverified',
}

const deepSeekZro: ModelCatalogEntry = {
  ...deepSeekCor,
  id: 'zro-prod/zro/deepseek-v4.1-flash',
  intelligenceScore: 73,
  intelligenceIndex: 33,
  intelligenceBars: 3,
  creditTier: 'balanced',
  accessClass: 'standard',
  creditCost: 6,
  visionStatus: 'supported',
  capabilities: {
    text: true,
    vision: true,
    files: true,
    tools: true,
    reasoning: true,
    structuredOutput: true,
  },
  capabilityStatus: {
    text: 'supported',
    vision: 'supported',
    reasoning: 'supported',
    tools: 'supported',
    structuredOutput: 'supported',
    files: 'supported',
  },
}

const inactive: ModelCatalogEntry = {
  ...deepSeekCor,
  id: 'ag/gemini-3.7-flash-high',
  displayName: 'Gemini 3.7 Flash High',
  isActive: false,
  disabledReason: 'Sedang dalam perbaikan koneksi',
}

const pending: ModelCatalogEntry = {
  ...deepSeekCor,
  id: 'cx/new-model',
  displayName: 'New Model',
  isActive: true,
  evaluationStatus: 'pending',
  intelligenceIndex: null,
  accessMode: 'auto',
  accessClass: null,
  creditCost: null,
}

const catalog = [deepSeekCor, deepSeekZro, inactive, pending]

vi.mock('../../src/server/functions/models', () => ({
  getHistoricalCatalog: vi.fn(async () => catalog),
}))

vi.mock('../../src/components/chat/useModelCatalog', async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import('../../src/components/chat/useModelCatalog')
    >()
  return { ...actual, useModelCatalog: () => catalog }
})

function renderSelector(value = deepSeekCor.id, planId?: 'free' | 'pro' | 'ultra') {
  return render(
    <ModelSelector
      value={value}
      onChange={vi.fn()}
      planId={planId}
      compareEnabled={false}
      onCompareEnabledChange={vi.fn()}
      compareModelIds={[]}
      onCompareModelIdsChange={vi.fn()}
    />,
  )
}

async function openMenu() {
  fireEvent.click(screen.getByTestId('model-selector-trigger'))
  await waitFor(() => {
    expect(screen.getByTestId('model-search-input')).toBeTruthy()
  })
}

describe('P4 model selector semantics', () => {
  afterEach(cleanup)

  it('shows name-first rows with tier labels and no raw gateway routes', async () => {
    renderSelector()
    await openMenu()

    const corOption = screen.getByTestId(`model-option-${deepSeekCor.id}`)
    const zroOption = screen.getByTestId(`model-option-${deepSeekZro.id}`)

    expect(corOption.textContent).toContain('DeepSeek V4.1 Flash')
    expect(corOption.textContent).toContain('Premium')
    expect(corOption.textContent).not.toContain('kredit / permintaan')
    expect(corOption.textContent).not.toContain('cor-prod')
    expect(zroOption.textContent).toContain('Standard')
    expect(zroOption.textContent).not.toContain('kredit / permintaan')
    expect(zroOption.textContent).not.toContain('zro-prod')
    expect(zroOption.textContent).toContain('Vision')
  })

  it('disables inactive and unconfigured models with honest reasons', async () => {
    renderSelector()
    await openMenu()

    const inactiveOption = screen.getByTestId(`model-option-${inactive.id}`)
    const pendingOption = screen.getByTestId(`model-option-${pending.id}`)

    expect(inactiveOption.getAttribute('aria-disabled')).toBe('true')
    expect(inactiveOption.textContent).toContain('Tidak tersedia')
    expect(inactiveOption.textContent).toContain(
      'Sedang dalam perbaikan koneksi',
    )
    expect(pendingOption.getAttribute('aria-disabled')).toBe('true')
    expect(pendingOption.textContent).toContain('Klasifikasi belum ditentukan')
    expect(pendingOption.textContent).toContain('Belum dinilai')
  })

  it('keeps route search working for duplicate display names', async () => {
    renderSelector()
    await openMenu()
    fireEvent.change(screen.getByTestId('model-search-input'), {
      target: { value: 'zro' },
    })

    await waitFor(() => {
      expect(screen.getByTestId(`model-option-${deepSeekZro.id}`)).toBeTruthy()
    })
    expect(screen.queryByTestId(`model-option-${deepSeekCor.id}`)).toBeNull()
  })

  it('explains an unavailable selected model before submit', () => {
    renderSelector(inactive.id)
    const notice = screen.getByTestId('model-selector-unavailable')
    expect(notice.textContent).toContain('Tidak tersedia')
    expect(notice.textContent).toContain('Pilih model lain')
  })

  it('keeps premium models visible but blocked for free accounts, with an upgrade path', async () => {
    renderSelector(deepSeekCor.id, 'free')
    await openMenu()

    const premiumOption = screen.getByTestId(`model-option-${deepSeekCor.id}`)
    expect(premiumOption.getAttribute('aria-disabled')).toBe('true')
    expect(premiumOption.textContent).toContain('Premium')
    expect(premiumOption.textContent).toContain('Perlu paket Pro')
    expect(screen.getByTestId('model-upgrade-link').getAttribute('href')).toBe(
      '/pricing',
    )
    expect(screen.getByTestId('model-selector-premium').textContent).toContain(
      'Pro atau Ultra',
    )
  })

  it('allows premium selection for paid accounts', async () => {
    renderSelector(deepSeekCor.id, 'pro')
    await openMenu()

    expect(
      screen.getByTestId(`model-option-${deepSeekCor.id}`).getAttribute(
        'aria-disabled',
      ),
    ).toBe('false')
    expect(screen.queryByTestId('model-upgrade-link')).toBeNull()
  })
})
