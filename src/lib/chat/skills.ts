import type { ArtifactKind as ArtifactDomainKind } from '../artifacts/contracts'

export const SKILL_IDS = [
  'none',
  'checklist',
  'prd-plan',
  'agent-skill',
  'design-canvas',
] as const

export type SkillId = (typeof SKILL_IDS)[number]
export type ArtifactSkillId =
  | 'checklist'
  | 'prd-plan'
  | 'agent-skill'
  | 'design-canvas'

export type SkillOutputMode = 'chat' | 'artifact'

export type ArtifactKind = ArtifactDomainKind

export type SkillDefinition = {
  id: SkillId
  label: string
  desc: string
  example: string
  outputMode: SkillOutputMode
  supportsCompare: boolean
  artifactKind: ArtifactKind | null
}

export const SKILL_REGISTRY: Record<SkillId, SkillDefinition> = {
  none: {
    id: 'none',
    label: 'Tanpa skill',
    desc: 'Jawaban natural',
    example: 'Tanyakan apa saja ke ZonaLLM...',
    outputMode: 'chat',
    supportsCompare: true,
    artifactKind: null,
  },
  checklist: {
    id: 'checklist',
    label: 'Checklist',
    desc: 'Checklist terstruktur',
    example: 'Buatkan checklist untuk ',
    outputMode: 'artifact',
    supportsCompare: true,
    artifactKind: 'checklist',
  },
  'prd-plan': {
    id: 'prd-plan',
    label: 'Plan',
    desc: 'Perencanaan sesuai kebutuhan',
    example: 'Buat rencana implementasi untuk ',
    outputMode: 'artifact',
    supportsCompare: false,
    artifactKind: 'prd',
  },
  'agent-skill': {
    id: 'agent-skill',
    label: 'Agent Skill',
    desc: 'SKILL.md modular',
    example: 'Buatkan SKILL.md untuk ',
    outputMode: 'artifact',
    supportsCompare: false,
    artifactKind: 'agent-skill',
  },
  'design-canvas': {
    id: 'design-canvas',
    label: 'Design Canvas',
    desc: 'Desain UI multi-frame',
    example: 'Buat desain website atau aplikasi untuk ',
    outputMode: 'artifact',
    supportsCompare: false,
    artifactKind: 'design-canvas',
  },
}

export const ARTIFACT_SKILL_IDS = (
  Object.values(SKILL_REGISTRY) satisfies SkillDefinition[]
)
  .filter((s) => s.outputMode === 'artifact')
  .map((s) => s.id)

export function getSkillDefinition(id: string): SkillDefinition {
  const found = (SKILL_REGISTRY as Record<string, SkillDefinition>)[id]
  return found ?? SKILL_REGISTRY.none
}

export function isArtifactSkill(id: string): boolean {
  return getSkillDefinition(id).outputMode === 'artifact'
}

export function skillSupportsCompare(id: string): boolean {
  return getSkillDefinition(id).supportsCompare
}

export function artifactKindForSkill(id: string): ArtifactKind | null {
  return getSkillDefinition(id).artifactKind
}
