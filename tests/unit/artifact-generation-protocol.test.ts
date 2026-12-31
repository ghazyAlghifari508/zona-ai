import { describe, expect, it } from 'vitest'
import {
  ARTIFACT_ASSISTANT_OPEN,
  ARTIFACT_BODY_CLOSE,
  ARTIFACT_BODY_OPEN,
  ArtifactGenerationProtocolError,
  createArtifactGenerationParser,
} from '../../src/lib/ai/artifact-generation-protocol'

describe('artifact generation output protocol', () => {
  it('routes assistant and artifact payloads to separate callbacks across split markers', () => {
    const assistantDeltas: string[] = []
    const artifactDeltas: string[] = []
    const parser = createArtifactGenerationParser(
      (delta) => assistantDeltas.push(delta),
      (delta) => artifactDeltas.push(delta),
    )
    const output = `${ARTIFACT_ASSISTANT_OPEN}assistant-token${ARTIFACT_BODY_OPEN}artifact-token${ARTIFACT_BODY_CLOSE}`
    for (const chunk of output.match(/.{1,7}/gs) ?? []) parser.push(chunk)

    const result = parser.finish()
    expect(assistantDeltas.join('')).toBe('assistant-token')
    expect(artifactDeltas.join('')).toBe('artifact-token')
    expect(result).toEqual({
      assistantText: 'assistant-token',
      artifactText: 'artifact-token',
    })
  })

  it('rejects preamble and trailing content outside the envelope', () => {
    const parser = createArtifactGenerationParser(
      () => {},
      () => {},
    )
    expect(() =>
      parser.push(
        `unexpected${ARTIFACT_ASSISTANT_OPEN}a${ARTIFACT_BODY_OPEN}b${ARTIFACT_BODY_CLOSE}`,
      ),
    ).toThrow(ArtifactGenerationProtocolError)

    const trailing = createArtifactGenerationParser(
      () => {},
      () => {},
    )
    expect(() =>
      trailing.push(
        `${ARTIFACT_ASSISTANT_OPEN}a${ARTIFACT_BODY_OPEN}b${ARTIFACT_BODY_CLOSE}extra`,
      ),
    ).toThrow(ArtifactGenerationProtocolError)
  })

  it('uses the assistant text after a standalone opening marker and ignores earlier output', () => {
    const deltas: string[] = []
    const parser = createArtifactGenerationParser(
      (delta) => deltas.push(delta),
      () => {},
    )
    const output = `untrusted-preamble\n\n${ARTIFACT_ASSISTANT_OPEN}assistant-token${ARTIFACT_BODY_OPEN}artifact-token${ARTIFACT_BODY_CLOSE}`
    for (const chunk of output.match(/.{1,5}/gs) ?? []) parser.push(chunk)
    expect(parser.finish()).toEqual({
      assistantText: 'assistant-token',
      artifactText: 'artifact-token',
    })
    expect(deltas.join('')).toBe('assistant-token')
  })

  it('accepts a bounded conversational response followed by the explicit artifact delimiters', () => {
    const deltas: string[] = []
    const parser = createArtifactGenerationParser(
      (delta) => deltas.push(delta),
      () => {},
    )
    parser.push('assistant-token')
    expect(deltas).toHaveLength(0)
    parser.push(`${ARTIFACT_BODY_OPEN}artifact-token${ARTIFACT_BODY_CLOSE}`)
    expect(parser.finish()).toEqual({
      assistantText: 'assistant-token',
      artifactText: 'artifact-token',
    })
  })

  it('rejects unmarked structured content before the artifact delimiter without streaming it', () => {
    const deltas: string[] = []
    const parser = createArtifactGenerationParser(
      (delta) => deltas.push(delta),
      () => {},
    )
    expect(() =>
      parser.push(
        `{"type":"checklist"}${ARTIFACT_BODY_OPEN}artifact-token${ARTIFACT_BODY_CLOSE}`,
      ),
    ).toThrow(ArtifactGenerationProtocolError)
    expect(deltas).toHaveLength(0)
  })

  it('enforces the artifact byte ceiling while reading', () => {
    const parser = createArtifactGenerationParser(
      () => {},
      () => {},
      4,
    )
    expect(() =>
      parser.push(
        `${ARTIFACT_ASSISTANT_OPEN}a${ARTIFACT_BODY_OPEN}12345${ARTIFACT_BODY_CLOSE}`,
      ),
    ).toThrow(ArtifactGenerationProtocolError)
  })

  it('rejects an incomplete or empty envelope', () => {
    const incomplete = createArtifactGenerationParser(
      () => {},
      () => {},
    )
    incomplete.push(`${ARTIFACT_ASSISTANT_OPEN}a${ARTIFACT_BODY_OPEN}b`)
    expect(() => incomplete.finish()).toThrow(ArtifactGenerationProtocolError)

    const empty = createArtifactGenerationParser(
      () => {},
      () => {},
    )
    empty.push(
      `${ARTIFACT_ASSISTANT_OPEN}${ARTIFACT_BODY_OPEN}b${ARTIFACT_BODY_CLOSE}`,
    )
    expect(() => empty.finish()).toThrow(ArtifactGenerationProtocolError)
  })
})
