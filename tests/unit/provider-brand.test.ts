import { describe, expect, it } from 'vitest'
import { resolveBrandKey } from '../../src/components/ui/ProviderIcons'

describe('provider brand resolution', () => {
  it('prefers the model developer over the inference provider', () => {
    expect(resolveBrandKey('Poolside', 'nvidia')).toBe('poolside')
    expect(resolveBrandKey('NVIDIA', 'nvidia')).toBe('nvidia')
    expect(resolveBrandKey('SubQ', 'subq-prod')).toBe('subq')
  })

  it('falls back to the provider when the vendor is missing or unknown', () => {
    expect(resolveBrandKey(undefined, 'codex')).toBe('codex')
    expect(resolveBrandKey('', 'antigravity')).toBe('antigravity')
    expect(resolveBrandKey('Unknown', 'nvidia')).toBe('nvidia')
  })
})
