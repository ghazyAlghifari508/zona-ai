import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ConversationLoadError,
  ConversationLoading,
} from '../../src/components/chat/ConversationMessageStates'

describe('conversation message states', () => {
  afterEach(cleanup)

  it('renders a status-only loading placeholder without empty-state copy', () => {
    const { container } = render(<ConversationLoading />)

    expect(screen.getByTestId('conversation-loading')).toBeTruthy()
    expect(screen.getByRole('status')).toBeTruthy()
    expect(screen.getByText('Memuat percakapan')).toBeTruthy()
    expect(container.textContent).not.toContain('Mulai percakapan')
    expect(container.textContent).not.toContain('Tanyakan apa saja')
  })

  it('reports a load failure honestly and retries on demand', () => {
    const onRetry = vi.fn()
    render(<ConversationLoadError onRetry={onRetry} />)

    expect(screen.getByText('Percakapan gagal dimuat.')).toBeTruthy()
    fireEvent.click(screen.getByTestId('conversation-load-error-retry'))
    expect(onRetry).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('Mulai percakapan')).toBeNull()
  })
})
