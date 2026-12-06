export type UserListState = 'rows' | 'loading' | 'error' | 'no-match' | 'empty'

interface UserListStateInput {
  rowCount: number
  isLoading: boolean
  hasError: boolean
  hasActiveFilters: boolean
}

export function resolveUserListState({
  rowCount,
  isLoading,
  hasError,
  hasActiveFilters,
}: UserListStateInput): UserListState {
  if (rowCount > 0) return 'rows'
  if (isLoading) return 'loading'
  if (hasError) return 'error'
  if (hasActiveFilters) return 'no-match'
  return 'empty'
}
