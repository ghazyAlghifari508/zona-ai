import { describe, expect, it } from 'vitest'
import {
  p1ReportSchema,
  p1RouteMetadata,
} from '../../src/lib/models/p1-evidence'
import {
  type P1TaskResult,
  p1CategoryWeights,
  p1TaskCategories,
  p1Tasks,
  rankModels,
  scoreRubric,
  scoreTask,
  summarizeModel,
} from '../../src/lib/models/p1-suite'

describe('p1 suite definition', () => {
  it('keeps task ids unique and covers every weighted task category', () => {
    expect(new Set(p1Tasks.map((task) => task.id)).size).toBe(p1Tasks.length)
    for (const category of p1TaskCategories) {
      expect(
        p1Tasks.filter((task) => task.category === category).length,
      ).toBeGreaterThanOrEqual(3)
    }
    expect(
      Object.values(p1CategoryWeights).reduce(
        (total, weight) => total + weight,
        0,
      ),
    ).toBeCloseTo(1)
  })

  it('scores every exact task perfectly against its own expected answer', () => {
    for (const task of p1Tasks) {
      if (task.scoring.kind !== 'exact') continue
      expect(scoreTask(task, JSON.stringify(task.scoring.expected))).toBe(1)
    }
  })

  it('declares a developer for every target route', () => {
    for (const route of Object.keys(p1RouteMetadata))
      expect(route.split('/').length).toBeGreaterThanOrEqual(2)
  })
})

describe('p1 rubric scoring', () => {
  it('requires every token and rejects forbidden tokens', () => {
    expect(
      scoreRubric('Parameter opsional boleh dihilangkan, wajib harus diisi.', {
        required: ['opsional', 'wajib'],
      }),
    ).toBe(1)
    expect(
      scoreRubric('Parameter opsional boleh dihilangkan.', {
        required: ['opsional', 'wajib'],
      }),
    ).toBe(0.5)
    expect(
      scoreRubric('Parameter opsional dan wajib sama.', {
        required: ['opsional', 'wajib'],
        forbidden: ['sama'],
      }),
    ).toBe(0)
  })

  it('enforces the structural pattern', () => {
    const rubric = {
      required: ['1. '],
      pattern: '^1\\. .+\\n2\\. .+\\n3\\. .+$',
    }
    expect(scoreRubric('1. Aceh\n2. Bali\n3. Jawa Barat', rubric)).toBe(1)
    expect(scoreRubric('1. Aceh\n2. Bali', rubric)).toBe(0)
    expect(scoreRubric('Aceh, Bali, Jawa Barat', rubric)).toBe(0)
  })
})

describe('p1 summaries', () => {
  const results = (entries: Record<string, P1TaskResult>) =>
    new Map(Object.entries(entries))

  it('averages per category, penalizes missing planned tasks and tracks medians', () => {
    const summary = summarizeModel(
      'a/model',
      p1Tasks.filter((task) => task.category === 'coding'),
      results({
        'coding-1': { points: 1, latencyMs: 1000, completionTokens: 10 },
        'coding-2': { points: 0.5, latencyMs: 3000, completionTokens: 20 },
      }),
    )
    expect(summary.categories.coding).toBeCloseTo((100 * 1.5) / 5)
    expect(summary.validTasks).toBe(2)
    expect(summary.plannedTasks).toBe(5)
    expect(summary.complete).toBe(false)
    expect(summary.medianLatencyMs).toBe(2000)
    expect(summary.totalCompletionTokens).toBe(30)
  })

  it('marks token totals unknown when a call reports no usage', () => {
    const summary = summarizeModel(
      'a/model',
      p1Tasks.filter((task) => task.category === 'factual'),
      results({
        'factual-1': { points: 1, latencyMs: 100, completionTokens: null },
      }),
    )
    expect(summary.totalCompletionTokens).toBeNull()
  })

  it('normalizes speed and token efficiency across models and applies the weights', () => {
    const complete = p1TaskCategories.map((category) => [category, 80]) as never
    const base = {
      categories: Object.fromEntries(complete),
      plannedTasks: p1Tasks.length,
      validTasks: p1Tasks.length,
      complete: true,
    }
    const ranked = rankModels([
      {
        ...base,
        route: 'fast/model',
        medianLatencyMs: 1000,
        totalCompletionTokens: 100,
        totalPoints: 10,
      },
      {
        ...base,
        route: 'slow/model',
        medianLatencyMs: 4000,
        totalCompletionTokens: 200,
        totalPoints: 10,
      },
    ])
    const fast = ranked[0]
    const slow = ranked[1]
    expect(fast.speedScore).toBe(100)
    expect(slow.speedScore).toBe(96)
    expect(fast.tokenEfficiencyScore).toBe(100)
    expect(slow.tokenEfficiencyScore).toBe(50)
    const textWeight = p1TaskCategories.reduce(
      (total, category) => total + 80 * p1CategoryWeights[category],
      0,
    )
    expect(fast.weightedScore).toBeCloseTo(
      textWeight +
        100 * p1CategoryWeights.speed +
        100 * p1CategoryWeights.tokenEfficiency,
    )
    expect(fast.tier).toBe('standard')
    expect(slow.tier).toBe('standard')
  })

  it('leaves incomplete models unpublished', () => {
    const [ranked] = rankModels([
      {
        route: 'a/model',
        categories: { coding: 100 },
        medianLatencyMs: 1000,
        totalCompletionTokens: 10,
        totalPoints: 1,
        validTasks: 1,
        plannedTasks: p1Tasks.length,
        complete: false,
      },
    ])
    expect(ranked.weightedScore).toBeNull()
    expect(ranked.tier).toBe('unpublished')
    expect(ranked.credit).toBeNull()
  })
})

describe('p1 report contract', () => {
  it('rejects a report without a hash or with an unknown tier', () => {
    const base = {
      version: 1,
      run: 'p1-test',
      suiteVersion: 'zona-p1-v1',
      seed: 1,
      generatedAt: new Date().toISOString(),
      manifestHash: 'a'.repeat(64),
      attemptsHash: 'b'.repeat(64),
      routes: [],
    }
    expect(() => p1ReportSchema.parse(base)).toThrow()
    expect(() =>
      p1ReportSchema.parse({
        ...base,
        routes: [
          {
            route: 'a/model',
            displayName: 'A',
            developer: 'A',
            provider: 'a',
            categories: {},
            medianLatencyMs: null,
            totalCompletionTokens: null,
            totalPoints: 0,
            validTasks: 0,
            plannedTasks: 1,
            complete: false,
            speedScore: null,
            tokenEfficiencyScore: null,
            weightedScore: null,
            tier: 'legendary',
            bars: null,
            credit: null,
            capabilities: null,
          },
        ],
      }),
    ).toThrow()
  })
})
