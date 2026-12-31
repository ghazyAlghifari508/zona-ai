import { describe, expect, it } from 'vitest'
import { ZodError } from 'zod'
import {
  type ArtifactStreamEvent,
  encodeArtifactSseEvent,
  parseArtifactStreamEvent,
} from '../../src/lib/ai/artifact-stream'
import {
  detectCurrentSection,
  generatePlanFilename,
  PLAN_MAX_BYTES,
  PRD_MIME_TYPE,
  sanitizeFilename,
  validatePlanContent,
} from '../../src/lib/ai/prd-artifact'

describe('Plan artifact utilities', () => {
  it('sanitizes unsafe filename characters and bounds length', () => {
    expect(sanitizeFilename('../../../release plan')).toBe('release-plan')
    expect(sanitizeFilename('a---b')).toBe('a-b')
    expect(sanitizeFilename('')).toBe('Plan')
    expect(sanitizeFilename('a'.repeat(150))).toHaveLength(100)
  })

  it('builds a filename from the document title', () => {
    expect(generatePlanFilename('Community Launch Roadmap')).toBe(
      'Plan-Community-Launch-Roadmap.md',
    )
    expect(generatePlanFilename('one two three four five six seven')).toBe(
      'Plan-One-Two-Three-Four-Five-Six.md',
    )
  })

  it('accepts product and non-product structures without fixed sections', () => {
    const productPlan = `# Product Delivery Plan\n\n## Scope\nShip onboarding with clear ownership, dependencies, and an explicit launch boundary.\n\n## Milestones\n- Confirm acceptance criteria\n- Validate rollout and rollback steps\n`
    const eventRoadmap = `# Community Event Roadmap\n\n| Stage | Action |\n| --- | --- |\n| Prepare | Confirm venue and accessibility requirements |\n| Deliver | Assign volunteer roles and check equipment |\n| Review | Collect outcomes and update the next plan |\n`

    expect(validatePlanContent(productPlan).valid).toBe(true)
    expect(validatePlanContent(eventRoadmap).valid).toBe(true)
  })

  it('rejects empty output, missing title, shallow body, and oversized input', () => {
    expect(validatePlanContent('').issues).toContain('empty-output')
    expect(validatePlanContent('x'.repeat(100)).issues).toContain(
      'missing-title',
    )
    expect(
      validatePlanContent('# Short\n\nOnly a few words.').issues,
    ).toContain('content-too-short')
    const oversized = validatePlanContent(
      `# Large Plan\n\n${'x'.repeat(PLAN_MAX_BYTES)}`,
    )
    expect(oversized.valid).toBe(false)
    expect(oversized.issues).toContain('oversized')
  })

  it('reports the most recent arbitrary section heading', () => {
    expect(detectCurrentSection('No heading')).toBeNull()
    expect(
      detectCurrentSection(
        '## Scope\nDetails\n### Optional Work\nMore\n## Rollback\nSteps',
      ),
    ).toBe('Rollback')
  })

  it('uses Markdown for all Plan artifacts', () => {
    expect(PRD_MIME_TYPE).toBe('text/markdown')
  })
})

describe('artifact stream protocol', () => {
  const generationId = '11111111-1111-4111-8111-111111111111'

  it('encodes stream events as SSE data frames', () => {
    const event: ArtifactStreamEvent = {
      type: 'artifact-status',
      generationId,
      modelId: 'model-internal',
      kind: 'prd',
      operation: 'create',
      phase: 'preparing',
    }
    expect(encodeArtifactSseEvent(event)).toBe(
      `data: ${JSON.stringify(event)}\n\n`,
    )
  })

  it('validates assistant response deltas as a distinct event', () => {
    const event = parseArtifactStreamEvent({
      type: 'artifact-assistant-text-delta',
      generationId,
      modelId: 'model-internal',
      kind: 'checklist',
      operation: 'create',
      text: 'short generated context',
    })
    expect(event.type).toBe('artifact-assistant-text-delta')
  })

  it('validates created artifacts and terminal events', () => {
    const created = parseArtifactStreamEvent({
      type: 'artifact-created',
      generationId,
      modelId: 'model-internal',
      kind: 'prd',
      operation: 'create',
      artifactId: generationId,
      versionId: generationId,
      title: 'Release plan',
      version: 1,
      messageId: generationId,
      conversationId: generationId,
      routerModelId: 'router/model',
      summary: 'assistant-response-fixture',
      artifact: {
        attachmentId: generationId,
        fileName: 'Plan-Release.md',
        fileSize: 1024,
        mimeType: 'text/markdown',
      },
    })
    expect(created.type).toBe('artifact-created')

    const done = parseArtifactStreamEvent({
      type: 'artifact-done',
      generationId,
      modelId: 'model-internal',
      kind: 'prd',
      operation: 'create',
      status: 'completed',
      messageId: generationId,
      conversationId: generationId,
    })
    expect(done.type).toBe('artifact-done')
  })

  it('rejects invalid event payloads at the stream boundary', () => {
    expect(() => parseArtifactStreamEvent(null)).toThrow(ZodError)
    expect(() =>
      parseArtifactStreamEvent({
        type: 'artifact-status',
        generationId,
        modelId: 'model-internal',
        kind: 'unknown-kind',
        operation: 'create',
        phase: 'preparing',
      }),
    ).toThrow(ZodError)
  })
})
