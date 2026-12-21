import { z } from 'zod'
import { p1CapabilitySchema } from './p1-capabilities'
import {
  type P1RankedModel,
  p1SuiteVersion,
  p1TaskCategories,
} from './p1-suite'

export const p1RouteMetadata = {
  'nvidia/nvidia/nemotron-3.5-lightning-30b-a3b': {
    displayName: 'Nemotron 3.5 Lightning 30B A3B',
    developer: 'NVIDIA',
    description: 'NVIDIA Nemotron 3.5 Lightning 30B A3B via 9Router.',
    aliases: ['nemotron', 'nemotron 3.5 lightning', 'lightning', 'nvidia'],
  },
  'nvidia/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning': {
    displayName: 'Nemotron 3 Nano Omni 30B A3B Reasoning',
    developer: 'NVIDIA',
    description: 'NVIDIA Nemotron 3 Nano Omni 30B A3B Reasoning via 9Router.',
    aliases: ['nemotron', 'nemotron 3 nano omni', 'nano omni', 'nvidia'],
  },
  'nvidia/poolside/laguna-xs-2.1': {
    displayName: 'Laguna XS 2.1',
    developer: 'Poolside',
    description: 'Poolside Laguna XS 2.1 via 9Router.',
    aliases: ['laguna', 'laguna xs', 'poolside'],
  },
  'subq-prod/subq-savant-1.4': {
    displayName: 'SubQ Savant 1.4',
    developer: 'SubQ',
    description: 'SubQ Savant 1.4 by Subquadratic via 9Router.',
    aliases: ['subq', 'savant', 'subquadratic'],
  },
} as const

export type P1TargetRoute = keyof typeof p1RouteMetadata

export const p1TargetRoutes = Object.keys(p1RouteMetadata) as P1TargetRoute[]

export const p1DefaultRoutes: readonly string[] = [
  ...p1TargetRoutes,
  'cx/gpt-6.2-sol',
  'ic-prod/mercury-3',
  'gh/gpt-4.1',
  'gcli/grok-4.7',
]

export function routeMetadata(route: string) {
  return p1RouteMetadata[route as P1TargetRoute] ?? null
}

const categoryScores = z
  .object(
    Object.fromEntries(
      p1TaskCategories.map((category) => [
        category,
        z.number().min(0).max(100).optional(),
      ]),
    ) as Record<(typeof p1TaskCategories)[number], z.ZodOptional<z.ZodNumber>>,
  )
  .partial()

export const p1RouteResultSchema = z
  .object({
    route: z.string().min(1),
    displayName: z.string().min(1),
    developer: z.string().min(1),
    provider: z.string().min(1),
    categories: categoryScores,
    medianLatencyMs: z.number().int().nonnegative().nullable(),
    totalCompletionTokens: z.number().int().nonnegative().nullable(),
    totalPoints: z.number().nonnegative(),
    validTasks: z.number().int().nonnegative(),
    plannedTasks: z.number().int().positive(),
    complete: z.boolean(),
    speedScore: z.number().min(0).max(100).nullable(),
    tokenEfficiencyScore: z.number().min(0).max(100).nullable(),
    weightedScore: z.number().min(0).max(100).nullable(),
    tier: z.enum(['premium', 'standard', 'unpublished']),
    bars: z.union([z.literal(2), z.literal(3), z.literal(4)]).nullable(),
    credit: z.number().int().nonnegative().nullable(),
    capabilities: p1CapabilitySchema.nullable(),
  })
  .strict()

export type P1RouteResult = z.infer<typeof p1RouteResultSchema>

export const p1ReportSchema = z
  .object({
    version: z.literal(1),
    run: z.string().min(1),
    suiteVersion: z.literal(p1SuiteVersion),
    seed: z.number().int().nonnegative(),
    generatedAt: z.iso.datetime(),
    manifestHash: z.string().regex(/^[a-f0-9]{64}$/),
    attemptsHash: z.string().regex(/^[a-f0-9]{64}$/),
    evidenceRef: z.string().min(1).optional(),
    routes: z.array(p1RouteResultSchema).min(1),
  })
  .strict()

export type P1Report = z.infer<typeof p1ReportSchema>

export function evidenceRef(report: P1Report): string {
  return `${report.run}:${report.attemptsHash}`
}

export function toRouteResult(
  route: string,
  ranked: P1RankedModel,
): P1RouteResult {
  const metadata = routeMetadata(route)
  const segments = route.split('/')
  return p1RouteResultSchema.parse({
    route,
    displayName: metadata?.displayName ?? route,
    developer: metadata?.developer ?? segments[0],
    provider: segments[0],
    categories: ranked.categories,
    medianLatencyMs: ranked.medianLatencyMs,
    totalCompletionTokens: ranked.totalCompletionTokens,
    totalPoints: Math.round(ranked.totalPoints * 1000) / 1000,
    validTasks: ranked.validTasks,
    plannedTasks: ranked.plannedTasks,
    complete: ranked.complete,
    speedScore: ranked.speedScore,
    tokenEfficiencyScore: ranked.tokenEfficiencyScore,
    weightedScore: ranked.weightedScore,
    tier: ranked.tier,
    bars: ranked.bars,
    credit: ranked.credit,
    capabilities: null,
  })
}
