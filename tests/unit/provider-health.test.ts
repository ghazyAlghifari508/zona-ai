import { afterEach, describe, expect, it } from 'vitest'
import { selectAutoCandidate } from '../../src/lib/models/auto-policy'
import {
  isModelCoolingDown,
  recordModelFailure,
  recordModelSuccess,
  resetProviderHealth,
} from '../../src/lib/models/provider-health'

afterEach(resetProviderHealth)

describe('provider health cooldown', () => {
  it('cools a model down only after repeated failures', () => {
    const now = 1_000_000
    recordModelFailure('model-x', now)
    expect(isModelCoolingDown('model-x', now)).toBe(false)
    recordModelFailure('model-x', now)
    expect(isModelCoolingDown('model-x', now)).toBe(true)
  })

  it('clears the cooldown after the window and on success', () => {
    const now = 2_000_000
    recordModelFailure('model-y', now)
    recordModelFailure('model-y', now)
    expect(isModelCoolingDown('model-y', now + 60_000)).toBe(true)
    expect(isModelCoolingDown('model-y', now + 10 * 60_000)).toBe(false)
    recordModelFailure('model-z', now)
    recordModelFailure('model-z', now)
    recordModelSuccess('model-z')
    expect(isModelCoolingDown('model-z', now)).toBe(false)
  })
})

describe('auto routing avoids cooled-down providers', () => {
  const candidates = [
    {
      id: 'fast-free',
      routerModelId: 'fast-free',
      credit: 1,
      tier: 'economy',
      profile: 'lightweight' as const,
      score: 40,
      vision: false,
      files: false,
    },
    {
      id: 'stable',
      routerModelId: 'stable',
      credit: 3,
      tier: 'balanced' as const,
      profile: 'lightweight' as const,
      score: 60,
      vision: false,
      files: false,
    },
  ]

  it('picks the cheapest candidate when none are failing', () => {
    const picked = selectAutoCandidate({ prompt: 'Halo', candidates })
    expect(picked?.id).toBe('fast-free')
  })

  it('skips candidates currently cooling down and falls back to the next eligible one', () => {
    const now = 5_000_000
    recordModelFailure('fast-free', now)
    recordModelFailure('fast-free', now)
    expect(isModelCoolingDown('fast-free', now)).toBe(true)
    const healthy = candidates.filter(
      (candidate) => !isModelCoolingDown(candidate.routerModelId, now),
    )
    const picked = selectAutoCandidate({ prompt: 'Halo', candidates: healthy })
    expect(picked?.id).toBe('stable')
  })

  it('keeps the normal policy when every candidate is cooling down', () => {
    const now = 6_000_000
    for (const candidate of candidates) {
      recordModelFailure(candidate.routerModelId, now)
      recordModelFailure(candidate.routerModelId, now)
    }
    const healthy = candidates.filter(
      (candidate) => !isModelCoolingDown(candidate.routerModelId, now),
    )
    expect(healthy).toHaveLength(0)
    const picked =
      selectAutoCandidate({ prompt: 'Halo', candidates: healthy }) ??
      selectAutoCandidate({ prompt: 'Halo', candidates })
    expect(picked?.id).toBe('fast-free')
  })
})
