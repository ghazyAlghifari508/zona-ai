export type CreditTier = 'economy' | 'balanced' | 'premium' | 'adaptive'

export function creditTierForCost(creditCost: number): CreditTier {
  if (creditCost <= 3) return 'economy'
  if (creditCost <= 9) return 'balanced'
  return 'premium'
}
