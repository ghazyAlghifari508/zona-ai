import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Composer } from '../../src/components/chat/Composer'

vi.mock('../../src/components/chat/useModelCatalog', async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import('../../src/components/chat/useModelCatalog')
    >()
  return { ...actual, useModelCatalog: () => [] }
})

describe('Composer navigation guard', () => {
  afterEach(cleanup)

  it('blocks submit while the target conversation is pending', () => {
    const onSend = vi.fn()
    render(<Composer onSend={onSend} credits={100} disabled />)

    const textarea = screen.getByTestId('composer-input')
    fireEvent.change(textarea, { target: { value: 'Halo' } })
    fireEvent.keyDown(textarea, { key: 'Enter', shiftKey: false })
    fireEvent.click(screen.getByTestId('send-button'))

    expect(onSend).not.toHaveBeenCalled()
    expect(screen.getByTestId('send-button')).toHaveProperty('disabled', true)
  })
})
