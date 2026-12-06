import { describe, expect, it } from 'vitest'
import {
  canSubmitCreditAdjustment,
  parseCreditAmountInput,
  projectCreditBalance,
} from '../../src/lib/admin/credit-adjustment'

describe('parseCreditAmountInput', () => {
  it('reads a whole number and drops any fraction the way the server does', () => {
    expect(parseCreditAmountInput('12.7')).toBe(12)
    expect(parseCreditAmountInput(' 40 ')).toBe(40)
    expect(parseCreditAmountInput('0')).toBe(0)
  })

  it('rejects empty, negative, and non-numeric input instead of treating it as zero', () => {
    expect(parseCreditAmountInput('')).toBeNull()
    expect(parseCreditAmountInput('-5')).toBeNull()
    expect(parseCreditAmountInput('abc')).toBeNull()
  })
})

describe('canSubmitCreditAdjustment', () => {
  it('requires a positive amount for add and deduct adjustments', () => {
    expect(canSubmitCreditAdjustment('add', 0)).toBe(false)
    expect(canSubmitCreditAdjustment('deduct', null)).toBe(false)
    expect(canSubmitCreditAdjustment('add', 50)).toBe(true)
  })

  it('allows setting the balance to zero but never to an unparsed value', () => {
    expect(canSubmitCreditAdjustment('set', 0)).toBe(true)
    expect(canSubmitCreditAdjustment('set', null)).toBe(false)
  })
})

describe('projectCreditBalance', () => {
  it('adds the amount for an add adjustment', () => {
    expect(
      projectCreditBalance({ current: 100, mode: 'add', amount: 50 }),
    ).toBe(150)
  })

  it('subtracts for a deduction and never drops below zero', () => {
    expect(
      projectCreditBalance({ current: 100, mode: 'deduct', amount: 30 }),
    ).toBe(70)
    expect(
      projectCreditBalance({ current: 100, mode: 'deduct', amount: 250 }),
    ).toBe(0)
  })

  it('replaces the balance for a set adjustment', () => {
    expect(
      projectCreditBalance({ current: 100, mode: 'set', amount: 20 }),
    ).toBe(20)
  })
})
