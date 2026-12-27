import { DISPLAY_LOCALE, DISPLAY_TIME_ZONE } from '../utils/constants'

type DateInput = Date | string | null | undefined

const DATE_OPTIONS: Intl.DateTimeFormatOptions = {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: DISPLAY_TIME_ZONE,
}

const DATE_TIME_OPTIONS: Intl.DateTimeFormatOptions = {
  ...DATE_OPTIONS,
  hour: '2-digit',
  minute: '2-digit',
}

const MISSING_VALUE = '-'

function toValidDate(value: DateInput): Date | null {
  if (!value) return null
  const date = typeof value === 'string' ? new Date(value) : value
  return Number.isNaN(date.getTime()) ? null : date
}

export function formatAdminNumber(value: number): string {
  return new Intl.NumberFormat(DISPLAY_LOCALE).format(value)
}

export function formatAdminDate(value: DateInput): string {
  const date = toValidDate(value)
  if (!date) return MISSING_VALUE
  return new Intl.DateTimeFormat(DISPLAY_LOCALE, DATE_OPTIONS).format(date)
}

export function formatAdminDateTime(value: DateInput): string {
  const date = toValidDate(value)
  if (!date) return MISSING_VALUE
  return new Intl.DateTimeFormat(DISPLAY_LOCALE, DATE_TIME_OPTIONS).format(date)
}
