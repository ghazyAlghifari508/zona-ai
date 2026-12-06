import { describe, expect, it } from 'vitest'
import {
  deriveAvailableModelCount,
  sumCreditsUsed,
} from '../../src/lib/admin/dashboard-metrics'

describe('deriveAvailableModelCount', () => {
  it('subtracts disabled models from the non-retired catalog', () => {
    expect(deriveAvailableModelCount(18, 2)).toBe(16)
  })

  it('never reports a negative count when disabled models outnumber the catalog snapshot', () => {
    expect(deriveAvailableModelCount(3, 5)).toBe(0)
  })
})

describe('sumCreditsUsed', () => {
  it('adds the credits deducted across the daily series', () => {
    expect(
      sumCreditsUsed([
        {
          date: '2026-12-05',
          label: '5 Des',
          creditsUsed: 120,
          transactionsCount: 3,
        },
        {
          date: '2026-12-06',
          label: '6 Des',
          creditsUsed: 250,
          transactionsCount: 9,
        },
      ]),
    ).toBe(370)
  })

  it('returns zero for a series without points', () => {
    expect(sumCreditsUsed([])).toBe(0)
  })
})
