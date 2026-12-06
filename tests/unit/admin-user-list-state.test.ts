import { describe, expect, it } from 'vitest'
import { resolveUserListState } from '../../src/lib/admin/user-list-state'

describe('resolveUserListState', () => {
  it('keeps the visible rows when a later request fails', () => {
    expect(
      resolveUserListState({
        rowCount: 3,
        isLoading: false,
        hasError: true,
        hasActiveFilters: false,
      }),
    ).toBe('rows')
  })

  it('shows loading only while no rows are available yet', () => {
    expect(
      resolveUserListState({
        rowCount: 0,
        isLoading: true,
        hasError: false,
        hasActiveFilters: false,
      }),
    ).toBe('loading')
  })

  it('treats a failed request as an error, not as an empty result', () => {
    expect(
      resolveUserListState({
        rowCount: 0,
        isLoading: false,
        hasError: true,
        hasActiveFilters: true,
      }),
    ).toBe('error')
  })

  it('reports no match when a search or filter returns nobody', () => {
    expect(
      resolveUserListState({
        rowCount: 0,
        isLoading: false,
        hasError: false,
        hasActiveFilters: true,
      }),
    ).toBe('no-match')
  })

  it('reports an empty directory when nothing is filtered and nobody exists', () => {
    expect(
      resolveUserListState({
        rowCount: 0,
        isLoading: false,
        hasError: false,
        hasActiveFilters: false,
      }),
    ).toBe('empty')
  })
})
