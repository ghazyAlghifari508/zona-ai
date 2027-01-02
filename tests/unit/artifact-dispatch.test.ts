import { describe, expect, it } from 'vitest'
import {
  resolveArtifactDispatch,
  type ArtifactMentionInput,
} from '../../src/lib/artifacts/mentions'

const ARTIFACT_A = '10000000-0000-4000-8000-0000000000a1'
const VERSION_A = '10000000-0000-4000-8000-0000000000a2'
const ARTIFACT_B = '10000000-0000-4000-8000-0000000000b1'
const VERSION_B = '10000000-0000-4000-8000-0000000000b2'

describe('resolveArtifactDispatch', () => {
  it('routes to artifact-revise when any revise mention is present, overriding selected skill', () => {
    const mentions: ArtifactMentionInput[] = [
      { artifactId: ARTIFACT_A, versionId: VERSION_A, mode: 'revise' },
    ]
    const dispatch = resolveArtifactDispatch({
      skillId: 'agent-skill',
      mentions,
    })
    expect(dispatch.type).toBe('artifact-revise')
    if (dispatch.type !== 'artifact-revise') throw new Error('wrong variant')
    expect(dispatch.targets).toEqual([
      { artifactId: ARTIFACT_A, versionId: VERSION_A, mode: 'revise' },
    ])
    expect(dispatch.context).toEqual([])
  })

  it('routes to artifact-create when skill is an artifact skill and no revise mentions exist', () => {
    const mentions: ArtifactMentionInput[] = [
      { artifactId: ARTIFACT_A, versionId: VERSION_A, mode: 'context' },
    ]
    const dispatch = resolveArtifactDispatch({
      skillId: 'prd-plan',
      mentions,
    })
    expect(dispatch.type).toBe('artifact-create')
    if (dispatch.type !== 'artifact-create') throw new Error('wrong variant')
    expect(dispatch.skillId).toBe('prd-plan')
    expect(dispatch.context).toEqual([
      { artifactId: ARTIFACT_A, versionId: VERSION_A, mode: 'context' },
    ])
  })

  it('routes to chat when no revise mentions and skill is not an artifact skill', () => {
    const mentions: ArtifactMentionInput[] = [
      { artifactId: ARTIFACT_A, versionId: VERSION_A, mode: 'context' },
    ]
    const dispatch = resolveArtifactDispatch({
      skillId: 'none',
      mentions,
    })
    expect(dispatch.type).toBe('chat')
    if (dispatch.type !== 'chat') throw new Error('wrong variant')
    expect(dispatch.context).toEqual([
      { artifactId: ARTIFACT_A, versionId: VERSION_A, mode: 'context' },
    ])
  })

  it('preserves context array order and partitions revise targets from context companions', () => {
    const mentions: ArtifactMentionInput[] = [
      { artifactId: ARTIFACT_B, versionId: VERSION_B, mode: 'context' },
      { artifactId: ARTIFACT_A, versionId: VERSION_A, mode: 'revise' },
    ]
    const dispatch = resolveArtifactDispatch({
      skillId: 'checklist',
      mentions,
    })
    expect(dispatch.type).toBe('artifact-revise')
    if (dispatch.type !== 'artifact-revise') throw new Error('wrong variant')
    expect(dispatch.targets).toHaveLength(1)
    expect(dispatch.targets[0].artifactId).toBe(ARTIFACT_A)
    expect(dispatch.context).toHaveLength(1)
    expect(dispatch.context[0].artifactId).toBe(ARTIFACT_B)
  })

  it('revises the open artifact when a follow-up omits mentions', () => {
    const dispatch = resolveArtifactDispatch({
      skillId: 'design-canvas',
      mentions: [],
      content: 'Tambahkan halaman pengaturan dengan gaya yang sama.',
      activeArtifact: {
        artifactId: ARTIFACT_A,
        versionId: VERSION_A,
        mode: 'revise',
      },
    })
    expect(dispatch.type).toBe('artifact-revise')
    if (dispatch.type !== 'artifact-revise') throw new Error('wrong variant')
    expect(dispatch.targets).toEqual([
      { artifactId: ARTIFACT_A, versionId: VERSION_A, mode: 'revise' },
    ])
    expect(dispatch.context).toEqual([])
  })

  it('still creates when the follow-up is a discussion, not a change', () => {
    for (const content of [
      'Bagaimana pendapatmu tentang desain ini?',
      'Jelaskan kenapa warna ini dipilih.',
      'Desain ini sudah benar?',
    ]) {
      const dispatch = resolveArtifactDispatch({
        skillId: 'design-canvas',
        mentions: [],
        content,
        activeArtifact: {
          artifactId: ARTIFACT_A,
          versionId: VERSION_A,
          mode: 'revise',
        },
      })
      expect(dispatch.type).toBe('artifact-create')
    }
  })

  it('targets the explicitly mentioned artifact, not the open one', () => {
    const dispatch = resolveArtifactDispatch({
      skillId: 'design-canvas',
      mentions: [
        { artifactId: ARTIFACT_B, versionId: VERSION_B, mode: 'context' },
      ],
      content: 'Tambahkan halaman pengaturan.',
      activeArtifact: {
        artifactId: ARTIFACT_A,
        versionId: VERSION_A,
        mode: 'revise',
      },
    })
    expect(dispatch.type).toBe('artifact-revise')
    if (dispatch.type !== 'artifact-revise') throw new Error('wrong variant')
    expect(dispatch.targets).toEqual([
      { artifactId: ARTIFACT_B, versionId: VERSION_B, mode: 'revise' },
    ])
  })

  it('keeps creating for non-artifact skills even with an open artifact', () => {
    const dispatch = resolveArtifactDispatch({
      skillId: 'none',
      mentions: [],
      content: 'Tambahkan satu bagian ke jawaban tadi.',
      activeArtifact: {
        artifactId: ARTIFACT_A,
        versionId: VERSION_A,
        mode: 'revise',
      },
    })
    expect(dispatch.type).toBe('chat')
  })

  it('keeps native documents on the chat path when a change is requested', () => {
    const dispatch = resolveArtifactDispatch({
      skillId: 'none',
      mentions: [
        { artifactId: ARTIFACT_A, versionId: VERSION_A, mode: 'context' },
      ],
      content: 'Tambah bagian ringkas tentang rencana mitigasi risiko.',
      nativeArtifactIds: [ARTIFACT_A],
    })
    expect(dispatch.type).toBe('chat')
    if (dispatch.type !== 'chat') throw new Error('wrong variant')
    expect(dispatch.context).toEqual([
      { artifactId: ARTIFACT_A, versionId: VERSION_A, mode: 'context' },
    ])
  })

  it('still revises a non-native artifact alongside a native context mention', () => {
    const dispatch = resolveArtifactDispatch({
      skillId: 'checklist',
      mentions: [
        { artifactId: ARTIFACT_A, versionId: VERSION_A, mode: 'context' },
        { artifactId: ARTIFACT_B, versionId: VERSION_B, mode: 'context' },
      ],
      content: 'Tambah bagian risiko.',
      nativeArtifactIds: [ARTIFACT_A],
    })
    expect(dispatch.type).toBe('artifact-revise')
    if (dispatch.type !== 'artifact-revise') throw new Error('wrong variant')
    expect(dispatch.targets).toEqual([
      { artifactId: ARTIFACT_B, versionId: VERSION_B, mode: 'revise' },
    ])
    expect(dispatch.context).toEqual([
      { artifactId: ARTIFACT_A, versionId: VERSION_A, mode: 'context' },
    ])
  })

  it('never targets a native document through the open-artifact fallback', () => {
    const dispatch = resolveArtifactDispatch({
      skillId: 'checklist',
      mentions: [],
      content: 'Tambah bagian risiko.',
      activeArtifact: {
        artifactId: ARTIFACT_A,
        versionId: VERSION_A,
        mode: 'revise',
      },
      nativeArtifactIds: [ARTIFACT_A],
    })
    expect(dispatch.type).toBe('artifact-create')
  })

  it('dispatches deterministically without any active canvas input', () => {
    // Explicit mention targets B even if UI / canvas might show A
    const mentions: ArtifactMentionInput[] = [
      { artifactId: ARTIFACT_B, versionId: VERSION_B, mode: 'revise' },
    ]
    const dispatch = resolveArtifactDispatch({
      skillId: 'none',
      mentions,
    })
    expect(dispatch.type).toBe('artifact-revise')
    if (dispatch.type !== 'artifact-revise') throw new Error('wrong variant')
    expect(dispatch.targets[0].artifactId).toBe(ARTIFACT_B)
  })
})
