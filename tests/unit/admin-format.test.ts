import { describe, expect, it } from 'vitest'
import {
  formatAdminDate,
  formatAdminDateTime,
  formatAdminNumber,
} from '../../src/lib/admin/format'

describe('admin formatting helpers', () => {
  it('groups thousands for admin counts and credit balances', () => {
    expect(formatAdminNumber(2480)).toBe('2.480')
  })

  it('formats a calendar date without a time component', () => {
    const formatted = formatAdminDate(new Date(2026, 11, 6, 14, 32))

    expect(formatted).toContain('6')
    expect(formatted).toContain('2026')
    expect(formatted).not.toContain('14.32')
  })

  it('formats date and time together for audit and feedback rows', () => {
    const formatted = formatAdminDateTime(new Date(2026, 11, 6, 14, 32))

    expect(formatted).toContain('6')
    expect(formatted).toContain('2026')
    expect(formatted).toContain('14.32')
  })

  it('accepts serialized ISO timestamps from server responses', () => {
    const iso = new Date(2026, 11, 6, 9, 5).toISOString()

    expect(formatAdminDateTime(iso)).toContain('09.05')
  })

  it('renders a placeholder when a timestamp is missing or invalid', () => {
    expect(formatAdminDate(null)).toBe('-')
    expect(formatAdminDateTime(undefined)).toBe('-')
    expect(formatAdminDateTime('not-a-date')).toBe('-')
  })
})
