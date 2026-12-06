/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { assertIsolatedTestDatabase } from './response-rating-fixtures'

describe('isolated test database guard', () => {
  it('refuses the application database by name', () => {
    expect(() =>
      assertIsolatedTestDatabase('postgresql://user@localhost:5432/zona_ai'),
    ).toThrow(/application database/)
  })

  it('accepts a dedicated test database', () => {
    expect(() =>
      assertIsolatedTestDatabase(
        'postgresql://postgres@localhost:5433/zona_ai_p3_test',
      ),
    ).not.toThrow()
  })
})
