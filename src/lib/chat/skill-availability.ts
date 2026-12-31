import { AppError } from '../utils/errors'
import type { SkillId } from './skills'

export const SKILL_AVAILABILITY: Record<SkillId, boolean> = {
  none: true,
  checklist: true,
  'prd-plan': true,
  'agent-skill': true,
  'design-canvas': true,
}

export const DISABLED_SKILL_IDS: readonly SkillId[] = (
  Object.keys(SKILL_AVAILABILITY) as SkillId[]
).filter((id) => id !== 'none' && !SKILL_AVAILABILITY[id])

let testOverrides: Partial<Record<SkillId, boolean>> | null = null

export function setSkillAvailabilityOverridesForTesting(
  overrides: Partial<Record<SkillId, boolean>> | null,
): void {
  testOverrides = overrides ? { ...overrides } : null
}

export function isSkillEnabled(id: string): boolean {
  const override = testOverrides?.[id as SkillId]
  if (override !== undefined) return override
  return SKILL_AVAILABILITY[id as SkillId] === true
}

export function resolveEnabledSkillId(id: string): string {
  return isSkillEnabled(id) ? id : 'none'
}

export function assertSkillAvailable(id: string): void {
  if (!isSkillEnabled(id)) {
    throw new AppError(
      'Fitur sementara dinonaktifkan.',
      400,
      'ERR-SKILL-DISABLED',
    )
  }
}
