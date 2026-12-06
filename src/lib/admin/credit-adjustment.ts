export type CreditAdjustmentMode = 'add' | 'deduct' | 'set'

export function parseCreditAmountInput(raw: string): number | null {
  const trimmed = raw.trim()
  if (trimmed === '') return null
  const value = Number(trimmed)
  if (!Number.isFinite(value) || value < 0) return null
  return Math.floor(value)
}

export function canSubmitCreditAdjustment(
  mode: CreditAdjustmentMode,
  amount: number | null,
): boolean {
  if (amount === null) return false
  return mode === 'set' ? true : amount > 0
}

export function projectCreditBalance({
  current,
  mode,
  amount,
}: {
  current: number
  mode: CreditAdjustmentMode
  amount: number
}): number {
  if (mode === 'add') return current + amount
  if (mode === 'deduct') return Math.max(0, current - amount)
  return Math.max(0, amount)
}
