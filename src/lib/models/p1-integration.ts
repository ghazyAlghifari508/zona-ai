import type { CapabilityStatusMap } from './capabilities'
import type { CatalogCapabilities } from './catalog-contract'
import {
  evidenceRef,
  type P1Report,
  type P1RouteResult,
  p1ReportSchema,
  routeMetadata,
} from './p1-evidence'
import { p1SuiteVersion, p1TaskCategories } from './p1-suite'
import { type ProviderIconKey, resolveProviderIconKey } from './provider-icons'

export type P1CatalogTier = 'premium' | 'standard' | 'unpublished'

export interface P1CatalogEntryPlan {
  route: string
  displayName: string
  vendor: string
  provider: string
  tier: P1CatalogTier
  rationale: string
  catalog: {
    displayName: string
    provider: string
    vendor: string
    description: string
    iconKey: ProviderIconKey | null
    intelligenceLevel: 1 | 2 | 3 | 4
    intelligenceScore: number
    intelligenceBars: 1 | 2 | 3 | 4
    intelligenceIndex: number | null
    benchmarkSourceUrl: string | null
    benchmarkVersion: string | null
    benchmarkVerifiedAt: string | null
    confidence: 'high' | 'medium' | 'low'
    creditCostMin: number
    creditCostMax: number
    creditCostConfigured: boolean
    creditTier: 'economy' | 'balanced' | 'premium' | 'adaptive'
    accessMode: 'auto' | 'standard' | 'premium'
    capabilityStatus: CapabilityStatusMap
    capabilities: CatalogCapabilities
    searchAliases: string[]
    contextWindow: number | null
    maxOutput: number | null
    category: string
    speedClass: string
    routingProfile:
      | 'lightweight'
      | 'coding'
      | 'reasoning'
      | 'general'
      | 'router'
    routingPriority: number
    evaluationStatus: 'verified' | 'inconclusive' | 'pending' | 'failed'
    evaluationSuiteVersion: string
    evidenceRef: string
    visionStatus:
      | 'supported'
      | 'unsupported'
      | 'unverified'
      | 'inconclusive'
      | 'not-tested'
    visionEvidence: string | null
    provenance: string
    observedAt: Date
    evaluationNotes: string
    lastEvaluated: string
  }
  settings: {
    status: 'active' | 'inactive'
    isActive: boolean
    disabledReason: string | null
  }
}

const UNSET_CAPABILITIES: CatalogCapabilities = {
  text: true,
  vision: false,
  files: false,
  tools: false,
  reasoning: false,
  structuredOutput: false,
}

function capabilitiesOf(row: P1RouteResult): CatalogCapabilities {
  if (!row.capabilities) return UNSET_CAPABILITIES
  return {
    text: row.capabilities.text,
    vision: row.capabilities.vision,
    files: false,
    tools: row.capabilities.tools,
    reasoning: row.capabilities.reasoning,
    structuredOutput: row.capabilities.structuredOutput,
  }
}

function visionStatusOf(
  row: P1RouteResult,
): P1CatalogEntryPlan['catalog']['visionStatus'] {
  if (!row.capabilities) return 'not-tested'
  if (row.capabilities.vision) return 'supported'
  const notes = row.capabilities.notes.join(' ')
  if (/vision not attributed/i.test(notes)) return 'inconclusive'
  if (/vision answered incorrectly/i.test(notes)) return 'unverified'
  return 'unverified'
}

function visionEvidenceOf(row: P1RouteResult): string | null {
  if (!row.capabilities) return null
  const notes = row.capabilities.notes.filter((note) => /vision/i.test(note))
  return notes.length ? notes.join('; ').slice(0, 500) : null
}

function strongestCategory(
  row: P1RouteResult,
): (typeof p1TaskCategories)[number] | null {
  const scored = p1TaskCategories.flatMap((category) => {
    const score = row.categories[category]
    return score === undefined ? [] : [{ category, score }]
  })
  if (!scored.length) return null
  return scored.sort((a, b) => b.score - a.score)[0].category
}

function routingProfileOf(
  row: P1RouteResult,
  tier: P1CatalogTier,
): P1CatalogEntryPlan['catalog']['routingProfile'] {
  if (tier === 'unpublished') return 'general'
  const strongest = strongestCategory(row)
  if (strongest === 'coding') return 'coding'
  if (strongest === 'reasoning') return 'reasoning'
  if (
    strongest === 'instruction' &&
    row.medianLatencyMs !== null &&
    row.medianLatencyMs < 5000 &&
    (row.weightedScore ?? 0) < 75
  )
    return 'lightweight'
  return 'general'
}

function categoryOf(row: P1RouteResult): string {
  const strongest = strongestCategory(row)
  switch (strongest) {
    case 'coding':
      return 'coding'
    case 'reasoning':
      return 'reasoning'
    case 'instruction':
      return 'instruction-following'
    case 'factual':
      return 'knowledge'
    case 'indonesian':
      return 'multilingual'
    default:
      return 'general'
  }
}

function speedClassOf(row: P1RouteResult): string {
  if (row.medianLatencyMs === null) return 'unknown'
  if (row.medianLatencyMs < 8000) return 'fast'
  if (row.medianLatencyMs < 20000) return 'medium'
  return 'slow'
}

function creditTierOf(
  bars: 1 | 2 | 3 | 4,
): P1CatalogEntryPlan['catalog']['creditTier'] {
  if (bars === 4) return 'premium'
  if (bars === 3) return 'balanced'
  if (bars === 2) return 'economy'
  return 'adaptive'
}

function unavailableReason(row: P1RouteResult): string | null {
  if (!row.capabilities) return 'Kapabilitas model belum diverifikasi'
  if (!row.capabilities.text)
    return 'Provider upstream tidak tersedia: saldo kredit habis (402)'
  if (!row.complete) return 'Evaluasi P1 belum lengkap'
  if (row.tier === 'unpublished')
    return `Skor P1 ${row.weightedScore ?? 0} di bawah ambang 65`
  return null
}

export function planP1Integration(input: unknown): P1CatalogEntryPlan[] {
  const report: P1Report = p1ReportSchema.parse(input)
  const ref = evidenceRef(report)
  if (report.evidenceRef && report.evidenceRef !== ref)
    throw new Error('Evidence reference does not match the report hashes')
  return report.routes.flatMap((row) => {
    const metadata = routeMetadata(row.route)
    if (!metadata) return []
    const available = row.capabilities?.text === true
    const evaluated = row.complete && row.weightedScore !== null && available
    const tier: P1CatalogTier = evaluated ? row.tier : 'unpublished'
    const bars: 1 | 2 | 3 | 4 = evaluated ? (row.bars ?? 1) : 1
    const credit = evaluated ? (row.credit ?? 0) : 0
    const reason = unavailableReason(row)
    const capabilities = capabilitiesOf(row)
    const visionStatus = visionStatusOf(row)
    const capabilityStatus: CapabilityStatusMap = {
      text: capabilities.text ? 'supported' : 'unsupported',
      vision:
        visionStatus === 'supported'
          ? 'supported'
          : visionStatus === 'unverified' || visionStatus === 'inconclusive'
            ? 'unknown'
            : 'unsupported',
      reasoning: capabilities.reasoning ? 'supported' : 'unsupported',
      tools: capabilities.tools ? 'supported' : 'unsupported',
      structuredOutput: capabilities.structuredOutput
        ? 'supported'
        : 'unsupported',
      files: capabilities.files ? 'supported' : 'unsupported',
    }
    const aliases = Array.from(
      new Set([
        row.displayName,
        metadata.developer,
        row.route,
        ...metadata.aliases,
      ]),
    )
    return [
      {
        route: row.route,
        displayName: row.displayName,
        vendor: metadata.developer,
        provider: row.provider,
        tier,
        rationale: [
          evaluated
            ? `Skor P1 terbobot ${row.weightedScore} (${row.tier}).`
            : `Belum terklasifikasi: ${reason ?? 'evidence tidak lengkap'}.`,
          `Basis: ${ref}.`,
        ].join(' '),
        catalog: {
          displayName: row.displayName,
          provider: row.provider,
          vendor: metadata.developer,
          description: metadata.description,
          iconKey: resolveProviderIconKey({
            vendor: metadata.developer,
            provider: row.provider,
            routerModelId: row.route,
          }),
          intelligenceLevel: bars,
          intelligenceScore: evaluated ? Math.round(row.weightedScore ?? 0) : 0,
          intelligenceBars: bars,
          intelligenceIndex: null,
          benchmarkSourceUrl: null,
          benchmarkVersion: null,
          benchmarkVerifiedAt: null,
          confidence: evaluated ? 'medium' : 'low',
          creditCostMin: credit,
          creditCostMax: credit,
          creditCostConfigured: true,
          creditTier: creditTierOf(bars),
          accessMode: tier === 'premium' ? 'premium' : 'standard',
          capabilityStatus,
          capabilities,
          searchAliases: aliases,
          contextWindow: row.capabilities?.contextAdvertisedTokens ?? null,
          maxOutput: row.capabilities?.maxOutputTokens ?? null,
          category: categoryOf(row),
          speedClass: speedClassOf(row),
          routingProfile: routingProfileOf(row, tier),
          routingPriority: evaluated
            ? Math.max(0, 100 - Math.round(row.weightedScore ?? 0))
            : 0,
          evaluationStatus: evaluated ? 'verified' : 'inconclusive',
          evaluationSuiteVersion: p1SuiteVersion,
          evidenceRef: ref,
          visionStatus,
          visionEvidence: visionEvidenceOf(row),
          provenance: 'zona-p1-benchmark',
          observedAt: new Date(report.generatedAt),
          evaluationNotes: JSON.stringify({
            suite: p1SuiteVersion,
            run: report.run,
            weightedScore: row.weightedScore,
            categories: row.categories,
            speedScore: row.speedScore,
            tokenEfficiencyScore: row.tokenEfficiencyScore,
            medianLatencyMs: row.medianLatencyMs,
            totalCompletionTokens: row.totalCompletionTokens,
            validTasks: row.validTasks,
            plannedTasks: row.plannedTasks,
            capabilities: row.capabilities,
          }),
          lastEvaluated: report.generatedAt,
        },
        settings: {
          status: tier === 'unpublished' ? 'inactive' : 'active',
          isActive: tier !== 'unpublished',
          disabledReason: tier === 'unpublished' ? reason : null,
        },
      },
    ]
  })
}
