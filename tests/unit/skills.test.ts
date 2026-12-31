import { describe, expect, it } from 'vitest'
import {
  ARTIFACT_SKILL_IDS,
  artifactKindForSkill,
  getSkillDefinition,
  isArtifactSkill,
  SKILL_IDS,
  skillSupportsCompare,
} from '../../src/lib/chat/skills'

describe('skill registry', () => {
  it('exposes exactly the five supported skill ids', () => {
    expect([...SKILL_IDS].sort()).toEqual(
      ['agent-skill', 'checklist', 'design-canvas', 'none', 'prd-plan'].sort(),
    )
  })

  it('exposes exactly the four artifact skill ids', () => {
    expect([...ARTIFACT_SKILL_IDS].sort()).toEqual(
      ['agent-skill', 'checklist', 'design-canvas', 'prd-plan'].sort(),
    )
  })

  it('marks prd-plan, agent-skill, checklist, and design-canvas as artifact skills', () => {
    expect(isArtifactSkill('prd-plan')).toBe(true)
    expect(isArtifactSkill('agent-skill')).toBe(true)
    expect(isArtifactSkill('checklist')).toBe(true)
    expect(isArtifactSkill('design-canvas')).toBe(true)
    expect(isArtifactSkill('none')).toBe(false)
    expect(isArtifactSkill('unknown-id')).toBe(false)
  })

  it('denies compare for single-only artifact skills', () => {
    expect(skillSupportsCompare('prd-plan')).toBe(false)
    expect(skillSupportsCompare('agent-skill')).toBe(false)
    expect(skillSupportsCompare('design-canvas')).toBe(false)
    expect(skillSupportsCompare('none')).toBe(true)
    expect(skillSupportsCompare('checklist')).toBe(true)
  })

  it('maps artifact skills to their kind and others to null', () => {
    expect(artifactKindForSkill('prd-plan')).toBe('prd')
    expect(artifactKindForSkill('agent-skill')).toBe('agent-skill')
    expect(artifactKindForSkill('checklist')).toBe('checklist')
    expect(artifactKindForSkill('design-canvas')).toBe('design-canvas')
    expect(artifactKindForSkill('none')).toBeNull()
  })

  it('falls back to the none definition for unknown ids', () => {
    expect(getSkillDefinition('bogus').id).toBe('none')
  })
})
