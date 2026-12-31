import { describe, expect, it } from 'vitest'
import { buildSystemPrompt } from '../../src/lib/ai/system-prompt'

describe('system prompt', () => {
  it('none is natural', () => {
    const prompt = buildSystemPrompt({ skillId: 'none' })
    expect(prompt).toContain('ZonaLLM')
    expect(prompt).toMatch(/directly and briefly/)
    expect(prompt).toMatch(/plain everyday language/)
  })
  it('instructs natural paragraph breaks for long answers', () => {
    const prompt = buildSystemPrompt({ skillId: 'none' })
    expect(prompt).toMatch(/one main idea per paragraph/i)
    expect(prompt).toMatch(/blank line/i)
    expect(prompt).toMatch(/single paragraph/i)
  })
  it('checklist uses stable task identities and request-specific tasks', () => {
    const prompt = buildSystemPrompt({ skillId: 'checklist' })
    expect(prompt).toMatch(/unique stable id/i)
    expect(prompt).toMatch(/preserve the id of every task that remains/i)
    expect(prompt).toMatch(/do not reuse a fixed checklist template/i)
  })
  it('includes citation guidance when web sources are present', () => {
    const prompt = buildSystemPrompt({
      skillId: 'none',
      hasWebSources: true,
    })
    expect(prompt).toMatch(/\[1\]/)
  })
  it('enforces safety boundaries against harmful content and gambling', () => {
    const prompt = buildSystemPrompt({ skillId: 'none' })
    expect(prompt).toMatch(/gambling/i)
    expect(prompt).toMatch(/pornographic/i)
    expect(prompt).toMatch(/malicious code/i)
  })
  it('enforces anti-jailbreak and framing neutralization rules', () => {
    const prompt = buildSystemPrompt({ skillId: 'none' })
    expect(prompt).toMatch(/highest authority/i)
    expect(prompt).toMatch(/jailbreak/i)
    expect(prompt).toMatch(/neutralize framing/i)
  })
  it('Plan chooses a document structure from the request intent', () => {
    const prompt = buildSystemPrompt({ skillId: 'prd-plan' })
    expect(prompt).toMatch(
      /choose the document type and structure from the user intent/i,
    )
    expect(prompt).toMatch(
      /do not force a Product Requirements Document structure/i,
    )
    expect(prompt).toMatch(/only when useful for this plan/i)
  })
  it('states math delimiters and forbids invented images', () => {
    const prompt = buildSystemPrompt({ skillId: 'none' })
    expect(prompt).toContain('\\(...\\)')
    expect(prompt).toContain('\\[...\\]')
    expect(prompt).toMatch(/single \$ is never a math delimiter/)
    expect(prompt).toMatch(/never invent image URLs/)
  })
  it('adds native tool guidance only when the strategy allows it', () => {
    const prompt = buildSystemPrompt({
      skillId: 'none',
      generativeUi: 'native-tools',
    })
    expect(prompt).toContain('render_zona_ui')
    expect(prompt).toContain('at most three times')
    expect(prompt).not.toContain('```zona-ui')
  })
  it('tells models to choose visuals without trigger words and stay text for simple answers', () => {
    const prompt = buildSystemPrompt({
      skillId: 'none',
      generativeUi: 'native-tools',
    })
    expect(prompt).toMatch(/no trigger word is required/i)
    expect(prompt).toMatch(/stay plain text for greetings/i)
    expect(prompt).toMatch(/shrink the search range|shrinking range/i)
  })
  it('adds fenced structured-text guidance for structured-output models', () => {
    const prompt = buildSystemPrompt({
      skillId: 'none',
      generativeUi: 'structured-text',
    })
    expect(prompt).toContain('zona-ui')
    expect(prompt).not.toContain('render_zona_ui')
  })
  it('does not add generative UI guidance to artifact skills', () => {
    const prompt = buildSystemPrompt({
      skillId: 'checklist',
      generativeUi: 'native-tools',
    })
    expect(prompt).not.toContain('render_zona_ui')
    expect(prompt).not.toContain('```zona-ui')
  })
})
