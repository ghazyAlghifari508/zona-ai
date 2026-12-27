import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  AdminCreditsView,
  type AdminCreditUserItem,
} from '../../src/routes/admin/credits'

const listCredits = vi.fn()
const adjustCredits = vi.fn()
const resetCredits = vi.fn()

vi.mock('../../src/server/functions/credits', () => ({
  listUserCreditsFn: (...args: unknown[]) => listCredits(...args),
  adjustUserCreditsFn: (...args: unknown[]) => adjustCredits(...args),
  resetDevCreditsFn: (...args: unknown[]) => resetCredits(...args),
}))

vi.mock('../../src/server/functions/admin-dashboard', () => ({
  getAdminDashboardMetricsFn: vi.fn(),
}))

const member: AdminCreditUserItem = {
  id: 'user-2',
  name: 'Budi Santoso',
  email: 'budi@zona.test',
  image: null,
  credits: 100,
  planId: 'free',
  role: 'user',
  banned: false,
  createdAt: '2026-02-03T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
}

const summary = { totalCredits: 12480, totalTransactions: 310 }

function renderCredits(devResetEnabled: boolean, user = member) {
  return render(
    <AdminCreditsView
      initialData={{ users: [user], total: 1, page: 1, limit: 20 }}
      summary={summary}
      devResetEnabled={devResetEnabled}
    />,
  )
}

function openRowMenu(name: string) {
  const trigger = screen.getByRole('button', { name: `Aksi untuk ${name}` })
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false })
  fireEvent.click(trigger)
}

beforeEach(() => {
  listCredits.mockReset()
  adjustCredits.mockReset()
  resetCredits.mockReset()
  adjustCredits.mockResolvedValue({
    success: true,
    newBalance: 112,
    previousBalance: 100,
  })
  resetCredits.mockResolvedValue({ success: true, newBalance: 100 })
})

afterEach(() => {
  cleanup()
})

describe('AdminCreditsView', () => {
  it('hides the development reset action outside development', () => {
    renderCredits(false)

    expect(
      screen.queryByRole('button', { name: `Aksi untuk ${member.name}` }),
    ).toBeNull()
    expect(screen.queryByTestId(`reset-credits-btn-${member.id}`)).toBeNull()
  })

  it.each([
    ['free', 100],
    ['pro', 2000],
    ['ultra', 10000],
  ] as const)(
    'confirms the %s plan allocation before resetting the balance',
    async (planId, allocation) => {
      resetCredits.mockResolvedValue({ success: true, newBalance: allocation })
      renderCredits(true, { ...member, planId })

      openRowMenu(member.name ?? '')
      fireEvent.click(
        screen.getByRole('menuitem', { name: `Reset ke ${allocation} (dev)` }),
      )

      expect(screen.getByText(`Reset saldo ke ${allocation} kredit`)).toBeTruthy()
      expect(resetCredits).not.toHaveBeenCalled()

      fireEvent.click(screen.getByTestId('confirm-reset-credits-btn'))

      await waitFor(() =>
        expect(resetCredits).toHaveBeenCalledWith({
          data: { targetUserId: member.id },
        }),
      )
    },
  )

  it('shows the resulting balance from the same whole amount the server receives', () => {
    renderCredits(false)

    fireEvent.click(screen.getByTestId(`adjust-credits-btn-${member.id}`))
    fireEvent.change(screen.getByTestId('adjust-credits-amount-input'), {
      target: { value: '12.7' },
    })

    expect(screen.getByTestId('adjust-credits-projected').textContent).toBe(
      '112',
    )
  })

  it('submits the normalized amount and blocks a zero add adjustment', async () => {
    renderCredits(false)

    fireEvent.click(screen.getByTestId(`adjust-credits-btn-${member.id}`))
    fireEvent.change(screen.getByTestId('adjust-credits-amount-input'), {
      target: { value: '0' },
    })

    const submit = screen.getByRole('button', {
      name: 'Terapkan saldo',
    }) as HTMLButtonElement
    expect(submit.disabled).toBe(true)

    fireEvent.change(screen.getByTestId('adjust-credits-amount-input'), {
      target: { value: '12.7' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Terapkan saldo' }))

    await waitFor(() =>
      expect(adjustCredits).toHaveBeenCalledWith({
        data: { userId: member.id, mode: 'add', amount: 12, reason: null },
      }),
    )
  })
})
