import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PricingSection } from '../../src/components/pricing/PricingSection'
import type { EntitlementModel } from '../../src/lib/pricing/entitlement'
import type { EntitlementSummary } from '../../src/lib/pricing/entitlement-summary'
import { getPlanById } from '../../src/lib/pricing/plans'

vi.mock('@tanstack/react-router', () => ({
  useRouter: () => ({
    navigate: vi.fn(),
    invalidate: vi.fn(),
  }),
}))

vi.mock('../../src/server/functions/payments', () => ({
  createPaymentFn: vi.fn(),
  getPaymentStatusFn: vi.fn(),
}))

vi.mock('../../src/lib/midtrans/snap-client', () => ({
  loadSnapJs: vi.fn(),
}))

afterEach(() => {
  cleanup()
})

const CATALOG_FIXTURE: EntitlementModel[] = [
  {
    id: 'cx/gpt-6.2-sol',
    displayName: 'GPT 6.2 Sol',
    vendor: 'OpenAI',
    provider: 'openai',
    creditTier: 'premium',
    status: 'active',
    evaluationStatus: 'verified',
    creditCost: 15,
  },
  {
    id: 'cc/claude-opus-5-5',
    displayName: 'Claude Opus 5.5',
    vendor: 'Anthropic',
    provider: 'claude',
    creditTier: 'premium',
    status: 'active',
    evaluationStatus: 'verified',
    creditCost: 15,
  },
  {
    id: 'ag/gemini-helium-high',
    displayName: 'Gemini Helium High',
    vendor: 'Google',
    provider: 'google',
    creditTier: 'premium',
    status: 'active',
    evaluationStatus: 'verified',
    creditCost: 15,
  },
  {
    id: 'tokenrouter/deepseek/deepseek-v4.1-flash-1214-free',
    displayName: 'DeepSeek V4.1 Flash 1214',
    vendor: 'DeepSeek',
    provider: 'deepseek',
    creditTier: 'premium',
    status: 'active',
    evaluationStatus: 'verified',
    creditCost: 15,
  },
  {
    id: 'ic-prod/mercury-3',
    displayName: 'Mercury 3',
    vendor: 'Inception Labs',
    provider: 'inception',
    creditTier: 'premium',
    status: 'retired',
    evaluationStatus: 'verified',
    creditCost: 15,
  },
  {
    id: 'wus-prod/alibaba/qwen3.8-flash:free',
    displayName: 'Qwen 3.8 Flash',
    vendor: 'Alibaba',
    provider: 'qwen',
    creditTier: 'balanced',
    status: 'active',
    evaluationStatus: 'verified',
    creditCost: 6,
  },
]

function trialSummary(
  overrides: Partial<EntitlementSummary> = {},
): EntitlementSummary {
  return {
    source: 'trial',
    trialActive: true,
    trialExpiresAt: '2027-01-03T17:00:00.000Z',
    trialExpired: false,
    trialDaysRemaining: 5,
    trialCredits: 300,
    adminGranted: false,
    ...overrides,
  }
}

describe('PricingSection', () => {
  it('renders canonical conversation limits and removes legacy disabled banners', () => {
    render(
      <PricingSection
        activePlanId="free"
        isAuthenticated={false}
        paymentsEnabled={false}
        premiumModels={CATALOG_FIXTURE}
      />,
    )

    expect(screen.getByTestId('plan-card-free').textContent).toContain(
      `Hingga ${getPlanById('free').maxMessagesPerConversation} pesan per percakapan`,
    )
    expect(screen.getByTestId('plan-card-pro').textContent).toContain(
      `Hingga ${getPlanById('pro').maxMessagesPerConversation} pesan per percakapan`,
    )
    expect(screen.getByTestId('plan-card-ultra').textContent).toContain(
      `Hingga ${getPlanById('ultra').maxMessagesPerConversation} pesan per percakapan`,
    )
    expect(screen.queryByTestId('payments-disabled-notice')).toBeNull()
    expect(
      screen.queryByText(
        /Pembelian kredit sedang tidak tersedia\. Paket dan harga tetap dapat dilihat\./,
      ),
    ).toBeNull()
    expect(screen.queryByText('Pembelian sedang tidak tersedia.')).toBeNull()
    expect(
      (screen.getByTestId('plan-button-pro') as HTMLButtonElement).disabled,
    ).toBe(true)
    expect(
      (screen.getByTestId('plan-button-ultra') as HTMLButtonElement).disabled,
    ).toBe(true)
  })

  it('derives active premium models dynamically and opens the full catalog in a dialog', () => {
    const { rerender } = render(
      <PricingSection
        activePlanId="free"
        isAuthenticated
        paymentsEnabled={false}
        premiumModels={CATALOG_FIXTURE}
      />,
    )

    const triggers = screen.getAllByTestId('premium-models-trigger')
    expect(triggers).toHaveLength(2)
    fireEvent.click(triggers[0])

    const dialog = screen.getByTestId('premium-models-dialog')
    expect(dialog.textContent).toContain('GPT 6.2 Sol')
    expect(dialog.textContent).toContain('Claude Opus 5.5')
    expect(dialog.textContent).toContain('Gemini Helium High')
    expect(dialog.textContent).toContain('DeepSeek V4.1 Flash 1214')
    expect(dialog.textContent).not.toContain('Mercury 3')
    expect(dialog.textContent).not.toContain('Qwen 3.8 Flash')
    expect(dialog.textContent).not.toContain('cx/gpt-6.2-sol')
    expect(screen.getAllByTestId('premium-model-item')).toHaveLength(4)

    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(screen.queryByTestId('premium-models-dialog')).toBeNull()

    rerender(
      <PricingSection
        activePlanId="free"
        isAuthenticated
        paymentsEnabled={false}
        premiumModels={[
          ...CATALOG_FIXTURE.filter((m) => m.id !== 'cc/claude-opus-5-5'),
          {
            id: 'future/alpha-model',
            displayName: 'Alpha Frontier',
            vendor: 'AlphaAI',
            provider: 'alpha',
            creditTier: 'premium',
            status: 'active',
            evaluationStatus: 'verified',
            creditCost: 15,
          },
        ]}
      />,
    )

    fireEvent.click(screen.getAllByTestId('premium-models-trigger')[0])
    const updatedDialog = screen.getByTestId('premium-models-dialog')
    expect(updatedDialog.textContent).toContain('Alpha Frontier')
    expect(updatedDialog.textContent).not.toContain('Claude Opus 5.5')
  })

  it('distinguishes active trial, expired trial, admin grant, and paid plans accurately', () => {
    const { rerender } = render(
      <PricingSection
        activePlanId="pro"
        entitlement={trialSummary()}
        isAuthenticated
        paymentsEnabled
        premiumModels={CATALOG_FIXTURE}
        balance={400}
      />,
    )

    expect(screen.getByTestId('pricing-active-plan').textContent).toContain(
      'Pro trial',
    )
    expect(screen.getByTestId('pricing-plan-detail').textContent).toContain(
      '5 hari tersisa',
    )
    expect(screen.getByTestId('plan-current-pro').textContent).toBe(
      'Trial aktif',
    )
    expect(screen.getByTestId('plan-button-pro').textContent).toContain(
      'Upgrade ke Pro',
    )

    rerender(
      <PricingSection
        activePlanId="pro"
        entitlement={trialSummary({ source: 'admin', adminGranted: true })}
        isAuthenticated
        paymentsEnabled
        premiumModels={CATALOG_FIXTURE}
        balance={2000}
      />,
    )
    expect(screen.getByTestId('pricing-active-plan').textContent).toContain(
      'Pro',
    )
    expect(screen.getByTestId('pricing-active-plan').textContent).not.toContain(
      'trial',
    )
    expect(screen.queryByTestId('pricing-plan-detail')).toBeNull()
    expect(screen.getByTestId('plan-current-pro').textContent).toBe(
      'Paket aktif',
    )

    rerender(
      <PricingSection
        activePlanId="free"
        entitlement={trialSummary({
          source: 'free',
          trialActive: false,
          trialExpired: true,
        })}
        isAuthenticated
        paymentsEnabled={false}
        premiumModels={CATALOG_FIXTURE}
        balance={100}
      />,
    )
    expect(screen.getByTestId('pricing-active-plan').textContent).toContain(
      'Free',
    )
    expect(screen.getByTestId('pricing-plan-detail').textContent).toContain(
      'Pro trial telah berakhir.',
    )

    rerender(
      <PricingSection
        activePlanId="ultra"
        entitlement={trialSummary({
          source: 'paid',
          trialActive: false,
          trialExpired: true,
        })}
        isAuthenticated
        paymentsEnabled
        premiumModels={CATALOG_FIXTURE}
        balance={10000}
      />,
    )
    expect(screen.getByTestId('pricing-active-plan').textContent).toContain(
      'Ultra',
    )
    expect(screen.queryByTestId('pricing-plan-detail')).toBeNull()
    expect(screen.getByTestId('plan-current-ultra').textContent).toBe(
      'Paket aktif',
    )
    expect(screen.getByTestId('plan-button-ultra').textContent).toContain(
      'Tambah kredit',
    )
  })
})
