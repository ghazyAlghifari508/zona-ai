import { describe, expect, it } from 'vitest'
import type { P1Capability } from '../../src/lib/models/p1-capabilities'
import { planP1Integration } from '../../src/lib/models/p1-integration'

const capability = (overrides: Partial<P1Capability> = {}): P1Capability => ({
  text: true,
  streaming: true,
  reasoning: true,
  vision: false,
  tools: true,
  structuredOutput: true,
  firstTokenMs: 400,
  contextVerifiedTokens: 5000,
  contextAdvertisedTokens: 128000,
  maxOutputTokens: 64000,
  notes: ['vision not attributed to route: served=mimo-v2.6-flash-free'],
  ...overrides,
})

const route = (overrides: Record<string, unknown> = {}) => ({
  route: 'nvidia/nvidia/nemotron-3.5-lightning-30b-a3b',
  displayName: 'Nemotron 3.5 Lightning 30B A3B',
  developer: 'NVIDIA',
  provider: 'nvidia',
  categories: {
    coding: 90,
    reasoning: 80,
    instruction: 70,
    factual: 85,
    indonesian: 75,
  },
  medianLatencyMs: 4000,
  totalCompletionTokens: 1000,
  totalPoints: 12,
  validTasks: 18,
  plannedTasks: 18,
  complete: true,
  speedScore: 90,
  tokenEfficiencyScore: 80,
  weightedScore: 88,
  tier: 'premium',
  bars: 4,
  credit: 15,
  capabilities: capability(),
  ...overrides,
})

const report = (routes: unknown[]) => ({
  version: 1,
  run: 'p1-test',
  suiteVersion: 'zona-p1-v1',
  seed: 1,
  generatedAt: new Date().toISOString(),
  manifestHash: 'a'.repeat(64),
  attemptsHash: 'b'.repeat(64),
  routes,
})

describe('p1 catalog integration planning', () => {
  it('activates a evaluated premium target with verified capabilities', () => {
    const [entry] = planP1Integration(report([route()]))
    expect(entry.tier).toBe('premium')
    expect(entry.settings).toEqual({
      status: 'active',
      isActive: true,
      disabledReason: null,
    })
    expect(entry.catalog.creditCostMax).toBe(15)
    expect(entry.catalog.creditTier).toBe('premium')
    expect(entry.catalog.evaluationStatus).toBe('verified')
    expect(entry.catalog.capabilities).toEqual({
      text: true,
      vision: false,
      files: false,
      tools: true,
      reasoning: true,
      structuredOutput: true,
    })
    expect(entry.catalog.visionStatus).toBe('inconclusive')
    expect(entry.catalog.searchAliases).toContain('NVIDIA')
  })

  it('keeps a low-scoring but evaluated model inactive with its measured credit', () => {
    const [entry] = planP1Integration(
      report([
        route({
          weightedScore: 50,
          tier: 'unpublished',
          bars: 2,
          credit: 3,
        }),
      ]),
    )
    expect(entry.tier).toBe('unpublished')
    expect(entry.settings.isActive).toBe(false)
    expect(entry.settings.disabledReason).toContain('ambang 65')
    expect(entry.catalog.evaluationStatus).toBe('verified')
    expect(entry.catalog.creditCostMax).toBe(3)
  })

  it('marks an unavailable provider inactive and inconclusive', () => {
    const [entry] = planP1Integration(
      report([
        route({
          route: 'subq-prod/subq-savant-1.4',
          displayName: 'SubQ Savant 1.4',
          developer: 'SubQ',
          provider: 'subq-prod',
          categories: {},
          medianLatencyMs: null,
          totalCompletionTokens: null,
          totalPoints: 0,
          validTasks: 0,
          complete: false,
          speedScore: null,
          tokenEfficiencyScore: null,
          weightedScore: null,
          tier: 'unpublished',
          bars: null,
          credit: null,
          capabilities: capability({
            text: false,
            streaming: false,
            reasoning: false,
            tools: false,
            structuredOutput: false,
            contextVerifiedTokens: 0,
            contextAdvertisedTokens: null,
            maxOutputTokens: null,
            notes: [],
          }),
        }),
      ]),
    )
    expect(entry.tier).toBe('unpublished')
    expect(entry.settings.isActive).toBe(false)
    expect(entry.settings.disabledReason).toContain('saldo kredit habis')
    expect(entry.catalog.evaluationStatus).toBe('inconclusive')
    expect(entry.catalog.creditCostMax).toBe(0)
    expect(entry.catalog.creditTier).toBe('adaptive')
  })

  it('ignores routes outside the P1 target manifest', () => {
    const plan = planP1Integration(
      report([route({ route: 'cx/gpt-6.2-sol', displayName: 'GPT 6.2 Sol' })]),
    )
    expect(plan).toEqual([])
  })
})
