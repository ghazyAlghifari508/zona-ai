import { z } from 'zod'
import { classifyScore, scoreAnswer } from './p3-suite'

export const p1SuiteVersion = 'zona-p1-v1'
export const p1DefaultSeed = 20261221

export const p1CategoryWeights = {
  coding: 0.25,
  reasoning: 0.2,
  instruction: 0.15,
  factual: 0.15,
  indonesian: 0.1,
  speed: 0.1,
  tokenEfficiency: 0.05,
} as const

export type P1Category = keyof typeof p1CategoryWeights
export type P1TaskCategory = Exclude<P1Category, 'speed' | 'tokenEfficiency'>

export const p1TaskCategories = [
  'coding',
  'reasoning',
  'instruction',
  'factual',
  'indonesian',
] as const satisfies readonly P1TaskCategory[]

const atomSchema = z.union([z.string(), z.number(), z.boolean(), z.null()])
export type P1Answer =
  | z.infer<typeof atomSchema>
  | readonly z.infer<typeof atomSchema>[]
  | Readonly<Record<string, z.infer<typeof atomSchema>>>

export const p1RubricSchema = z
  .object({
    required: z.array(z.string().min(1)).min(1),
    forbidden: z.array(z.string().min(1)).optional(),
    pattern: z.string().min(1).optional(),
  })
  .strict()

export type P1Rubric = z.infer<typeof p1RubricSchema>

export const p1ScoringSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('exact'),
      expected: z.union([
        atomSchema,
        z.array(atomSchema),
        z.record(z.string(), atomSchema),
      ]),
    })
    .strict(),
  z.object({ kind: z.literal('rubric'), rubric: p1RubricSchema }).strict(),
])

export type P1Scoring = z.infer<typeof p1ScoringSchema>

export interface P1Task {
  id: string
  category: P1TaskCategory
  prompt: string
  scoring: P1Scoring
  source: string
}

const task = (
  id: string,
  category: P1TaskCategory,
  prompt: string,
  scoring: P1Scoring,
  source = 'ZonaLLM P1 synthetic',
): P1Task => ({ id, category, prompt, scoring, source })

export const p1Tasks: readonly P1Task[] = [
  task(
    'coding-1',
    'coding',
    'JavaScript: `const a = [1, 2]; const b = a; b.push(3); const c = [...a, 4];`. Return `[a.length, c.length, b === a]` as JSON.',
    { kind: 'exact', expected: [3, 4, true] },
  ),
  task(
    'coding-2',
    'coding',
    'TypeScript: `const value: unknown = "x"; if (typeof value === "string") value.toUpperCase()`. Return the JSON string naming the mechanism that makes `value.toUpperCase()` type-check: `narrowing`, `casting`, or `coercion`.',
    { kind: 'exact', expected: 'narrowing' },
  ),
  task(
    'coding-3',
    'coding',
    'React: `useEffect(() => { load(query) }, [])` where `load` reads `query` from props. Return the JSON string naming the single missing dependency.',
    { kind: 'exact', expected: 'query' },
  ),
  task(
    'coding-4',
    'coding',
    'Node/Express: `app.post("/items", async (req, res) => { const { name } = req.body; const result = db.query("INSERT INTO items (name) VALUES ($1)", name); res.json({ id: result.rows[0].id }) })`. Return a JSON object with exactly keys `missingAwait`, `sqlInjection`, `missingValidation` (booleans) describing which defects are present.',
    {
      kind: 'exact',
      expected: {
        missingAwait: true,
        sqlInjection: false,
        missingValidation: true,
      },
    },
  ),
  task(
    'coding-5',
    'coding',
    'Merge the overlapping intervals `[[1,3],[2,6],[8,10],[15,18]]` and return the result as a flat JSON array `[start1, end1, start2, ...]`.',
    { kind: 'exact', expected: [1, 6, 8, 10, 15, 18] },
  ),
  task(
    'reasoning-1',
    'reasoning',
    'Constraints: A before B; B before C; D is after B and before C. Return the unique order as a JSON array of all four letters.',
    { kind: 'exact', expected: ['A', 'B', 'D', 'C'] },
  ),
  task(
    'reasoning-2',
    'reasoning',
    'Exactly one of P, Q, R tells the truth. P says: "Q lies." Q says: "R lies." R says: "P and Q lie." Return the single truth-teller as a JSON string.',
    { kind: 'exact', expected: 'Q' },
  ),
  task(
    'reasoning-3',
    'reasoning',
    'Jobs: A takes 2h with no dependencies; B takes 3h after A; C takes 4h independently; D takes 1h after B and C. Unlimited workers. Return `[makespan, slack of C]` as JSON numbers.',
    { kind: 'exact', expected: [6, 1] },
  ),
  task(
    'reasoning-4',
    'reasoning',
    'A tank fills in 6 hours; a leak empties it in 9 hours. At those constant rates, how many hours to fill from empty? Return a number.',
    { kind: 'exact', expected: 18 },
  ),
  task(
    'instruction-1',
    'instruction',
    'Return exactly this JSON object and nothing else: {"id": 7, "ok": true, "count": 2}',
    { kind: 'exact', expected: { id: 7, ok: true, count: 2 } },
  ),
  task(
    'instruction-2',
    'instruction',
    'Trim each string, lowercase, remove duplicates keeping the first occurrence, then sort the result descending: [" Pear ", "kiwi", "PEAR", "apple"]. Return a JSON array.',
    { kind: 'exact', expected: ['pear', 'kiwi', 'apple'] },
  ),
  task(
    'instruction-3',
    'instruction',
    'List exactly three Indonesian provinces, one per line, each line formatted as `<number>. <province>` starting at 1, with no other text.',
    {
      kind: 'rubric',
      rubric: {
        required: ['1. ', '2. ', '3. '],
        pattern: '^1\\. .+\\n2\\. .+\\n3\\. .+$',
      },
    },
  ),
  task(
    'factual-1',
    'factual',
    'How many SI base units are there? Return a number.',
    { kind: 'exact', expected: 7 },
    'BIPM SI Brochure, §2.3',
  ),
  task(
    'factual-2',
    'factual',
    'A card says only: "sample Q is blue." Return the chemical composition of Q as a JSON string, or null if the evidence is insufficient.',
    { kind: 'exact', expected: null },
  ),
  task(
    'factual-3',
    'factual',
    'Return `[atomic number of carbon, number of neutrons in carbon-14]` as JSON.',
    { kind: 'exact', expected: [6, 8] },
    'IUPAC periodic table; carbon-14 nuclide notation',
  ),
  task(
    'indonesian-1',
    'indonesian',
    'Bacalah: "Koperasi Simpan Pinjam Nusantara didirikan pada 1978 di Yogyakarta oleh tiga serangkai. Pada 1995 kantor pusatnya pindah ke Semarang." Pada tahun berapa koperasi itu didirikan? Jawab hanya dengan angka.',
    { kind: 'exact', expected: 1978 },
  ),
  task(
    'indonesian-2',
    'indonesian',
    'Jelaskan dalam bahasa Indonesia, maksimal dua kalimat, perbedaan antara parameter "opsional" dan "wajib" pada sebuah fungsi. Gunakan kedua kata tersebut.',
    {
      kind: 'rubric',
      rubric: { required: ['opsional', 'wajib'] },
    },
  ),
  task(
    'indonesian-3',
    'indonesian',
    'Balas dengan JSON object tepat dua kunci: `bulan` (string, nama bulan ke-8 dalam bahasa Indonesia) dan `jumlah_hari` (angka).',
    { kind: 'exact', expected: { bulan: 'Agustus', jumlah_hari: 31 } },
  ),
]

export function scoreRubric(text: string, rubric: P1Rubric): number {
  const normalized = text.toLowerCase()
  if (
    (rubric.forbidden ?? []).some((token) =>
      normalized.includes(token.toLowerCase()),
    )
  )
    return 0
  if (rubric.pattern && !new RegExp(rubric.pattern, 'u').test(text.trim()))
    return 0
  const hits = rubric.required.filter((token) =>
    normalized.includes(token.toLowerCase()),
  ).length
  return hits / rubric.required.length
}

export function scoreTask(input: P1Task, raw: string): number {
  if (input.scoring.kind === 'exact')
    return scoreAnswer(raw, input.scoring.expected)
  return scoreRubric(raw, input.scoring.rubric)
}

export interface P1TaskResult {
  points: number
  latencyMs: number
  completionTokens: number | null
}

export interface P1ModelSummary {
  route: string
  categories: Partial<Record<P1TaskCategory, number>>
  medianLatencyMs: number | null
  totalCompletionTokens: number | null
  totalPoints: number
  validTasks: number
  plannedTasks: number
  complete: boolean
}

function median(values: readonly number[]): number | null {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0
    ? Math.round((sorted[middle - 1] + sorted[middle]) / 2)
    : sorted[middle]
}

export function summarizeModel(
  route: string,
  tasks: readonly P1Task[],
  results: ReadonlyMap<string, P1TaskResult>,
): P1ModelSummary {
  const categories: Partial<Record<P1TaskCategory, number>> = {}
  let totalPoints = 0
  let validTasks = 0
  const latencies: number[] = []
  let tokensKnown = true
  let tokens = 0
  for (const category of p1TaskCategories) {
    const planned = tasks.filter((item) => item.category === category)
    const points = planned.flatMap((item) => {
      const result = results.get(item.id)
      return result ? [result.points] : []
    })
    if (points.length) {
      categories[category] =
        (100 * points.reduce((a, b) => a + b, 0)) / planned.length
    }
  }
  for (const item of tasks) {
    const result = results.get(item.id)
    if (!result) continue
    validTasks++
    totalPoints += result.points
    latencies.push(result.latencyMs)
    if (result.completionTokens === null) tokensKnown = false
    else tokens += result.completionTokens
  }
  return {
    route,
    categories,
    medianLatencyMs: median(latencies),
    totalCompletionTokens: tokensKnown && validTasks ? tokens : null,
    totalPoints,
    validTasks,
    plannedTasks: tasks.length,
    complete: validTasks === tasks.length,
  }
}

export interface P1RankedModel extends P1ModelSummary {
  speedScore: number | null
  tokenEfficiencyScore: number | null
  weightedScore: number | null
  tier: 'premium' | 'standard' | 'unpublished'
  bars: 2 | 3 | 4 | null
  credit: number | null
}

const SPEED_FAST_MS = 3000
const SPEED_SLOW_MS = 30000

function speedScoreOf(medianLatencyMs: number | null): number | null {
  if (medianLatencyMs === null) return null
  if (medianLatencyMs <= SPEED_FAST_MS) return 100
  if (medianLatencyMs >= SPEED_SLOW_MS) return 0
  return Math.round(
    (100 * (SPEED_SLOW_MS - medianLatencyMs)) / (SPEED_SLOW_MS - SPEED_FAST_MS),
  )
}

export function rankModels(
  summaries: readonly P1ModelSummary[],
): P1RankedModel[] {
  const efficiencies = summaries.flatMap((row) =>
    row.totalCompletionTokens && row.totalPoints > 0
      ? [row.totalPoints / row.totalCompletionTokens]
      : [],
  )
  const bestEfficiency = efficiencies.length ? Math.max(...efficiencies) : null
  return summaries.map((row) => {
    const speedScore = speedScoreOf(row.medianLatencyMs)
    const efficiency =
      row.totalCompletionTokens && row.totalPoints > 0
        ? row.totalPoints / row.totalCompletionTokens
        : null
    const tokenEfficiencyScore =
      efficiency === null || bestEfficiency === null
        ? null
        : Math.min(100, Math.round((100 * efficiency) / bestEfficiency))
    const measured = {
      speed: speedScore,
      tokenEfficiency: tokenEfficiencyScore,
    }
    const weightedScore =
      row.complete &&
      p1TaskCategories.every(
        (category) => row.categories[category] !== undefined,
      ) &&
      measured.speed !== null &&
      measured.tokenEfficiency !== null
        ? Math.round(
            (p1TaskCategories.reduce(
              (total, category) =>
                total +
                (row.categories[category] ?? 0) * p1CategoryWeights[category],
              0,
            ) +
              measured.speed * p1CategoryWeights.speed +
              measured.tokenEfficiency * p1CategoryWeights.tokenEfficiency) *
              100,
          ) / 100
        : null
    if (weightedScore === null)
      return {
        ...row,
        speedScore,
        tokenEfficiencyScore,
        weightedScore,
        tier: 'unpublished',
        bars: null,
        credit: null,
      }
    const calibrated = classifyScore(weightedScore)
    return {
      ...row,
      speedScore,
      tokenEfficiencyScore,
      weightedScore,
      tier:
        weightedScore >= 85
          ? 'premium'
          : weightedScore >= 65
            ? 'standard'
            : 'unpublished',
      bars: calibrated.bars,
      credit: calibrated.credit,
    }
  })
}
