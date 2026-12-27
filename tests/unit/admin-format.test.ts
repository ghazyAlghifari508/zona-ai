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

  it('renders one canonical calendar date for a fixed instant', () => {
    // 2026-12-06T07:32Z is 14:32 in Asia/Jakarta, the pinned display zone.
    expect(formatAdminDate('2026-12-06T07:32:00.000Z')).toBe('6 Des 2026')
  })

  it('renders date and time together in the pinned display zone', () => {
    // 2026-12-06T07:32Z → 14.32 Jakarta.
    expect(formatAdminDateTime('2026-12-06T07:32:00.000Z')).toBe(
      '6 Des 2026, 14.32',
    )
  })

  it('keeps an instant on the same calendar day regardless of process timezone', () => {
    // 2026-12-06T02:30Z is 09:30 Jakarta but still 6 Dec in UTC.
    expect(formatAdminDate('2026-12-06T02:30:00.000Z')).toBe('6 Des 2026')
    // 2026-12-05T20:00Z is 03:00 Jakarta on 6 Dec, so the rendered day is 6.
    expect(formatAdminDate('2026-12-05T20:00:00.000Z')).toBe('6 Des 2026')
  })

  it('accepts serialized ISO timestamps from server responses', () => {
    expect(formatAdminDateTime('2026-12-06T02:05:00.000Z')).toBe(
      '6 Des 2026, 09.05',
    )
  })

  it('renders a placeholder when a timestamp is missing or invalid', () => {
    expect(formatAdminDate(null)).toBe('-')
    expect(formatAdminDateTime(undefined)).toBe('-')
    expect(formatAdminDateTime('not-a-date')).toBe('-')
  })

  it('produces identical text when the process timezone changes', () => {
    const instant = '2026-01-15T02:30:00.000Z'
    const original = process.env.TZ
    try {
      process.env.TZ = 'UTC'
      const utc = [formatAdminDate(instant), formatAdminDateTime(instant)]
      process.env.TZ = 'America/Los_Angeles'
      const la = [formatAdminDate(instant), formatAdminDateTime(instant)]
      process.env.TZ = 'Asia/Jakarta'
      const jakarta = [formatAdminDate(instant), formatAdminDateTime(instant)]
      expect(utc).toEqual(la)
      expect(utc).toEqual(jakarta)
    } finally {
      if (original === undefined) delete process.env.TZ
      else process.env.TZ = original
    }
  })
})
