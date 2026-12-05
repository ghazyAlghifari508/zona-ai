import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MessageList } from '../../src/components/chat/MessageList'

vi.mock('../../src/components/chat/useModelCatalog', async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import('../../src/components/chat/useModelCatalog')
    >()
  return { ...actual, useModelCatalog: () => [] }
})

describe('conversation workspace empty state', () => {
  afterEach(cleanup)

  it('renders no conversation hero or subtitle for an empty message list', () => {
    const { container } = render(<MessageList messages={[]} />)

    expect(container.textContent).not.toContain('Mulai percakapan')
    expect(container.textContent).not.toContain('Tanyakan apa saja ke Zona.ai')
    expect(
      container
        .querySelector('[data-testid="message-list"]')
        ?.getAttribute('data-message-count'),
    ).toBe('0')
  })
})
