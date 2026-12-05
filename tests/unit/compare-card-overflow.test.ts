import { describe, expect, it } from 'vitest'
import { hasHiddenVerticalContent } from '../../src/lib/chat/compare-card-overflow'

describe('hasHiddenVerticalContent', () => {
  it('reports no hidden content when rendered content fits the visible area', () => {
    expect(
      hasHiddenVerticalContent({ scrollHeight: 300, clientHeight: 300 }),
    ).toBe(false)
  })

  it('ignores sub-pixel rounding differences between measured heights', () => {
    expect(
      hasHiddenVerticalContent({ scrollHeight: 301, clientHeight: 300 }),
    ).toBe(false)
  })

  it('reports hidden content once rendered content exceeds the visible area', () => {
    expect(
      hasHiddenVerticalContent({ scrollHeight: 302, clientHeight: 300 }),
    ).toBe(true)
  })

  it('reports no hidden content for an unrendered card', () => {
    expect(hasHiddenVerticalContent({ scrollHeight: 0, clientHeight: 0 })).toBe(
      false,
    )
  })
})
