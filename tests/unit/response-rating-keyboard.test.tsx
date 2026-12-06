import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ResponseRatingControls } from '../../src/components/chat/ResponseRatingControls'
import {
  NEUTRAL_RESPONSE_RATING,
  type ResponseRatingState,
} from '../../src/lib/chat/response-rating'

const TEST_ID = 'response-rating-keyboard'
const GENERATION = '83000000-0000-4000-8000-000000000001'

class FakeResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', FakeResizeObserver)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function StatefulControls({
  onChange,
}: {
  onChange: (next: ResponseRatingState) => void
}) {
  const [state, setState] = useState<ResponseRatingState>(
    NEUTRAL_RESPONSE_RATING,
  )
  return (
    <ResponseRatingControls
      testId={TEST_ID}
      generationRunId={GENERATION}
      state={state}
      onChange={(next) => {
        onChange(next)
        setState(next)
      }}
    />
  )
}

function likeControl() {
  return screen.getByTestId(`${TEST_ID}-like`)
}

function dislikeControl() {
  return screen.getByTestId(`${TEST_ID}-dislike`)
}

function reasonControl(reason: string) {
  return screen.getByTestId(`${TEST_ID}-reason-${reason}`)
}

describe('response rating keyboard operation', () => {
  it('renders the rating and reason choices as native buttons', () => {
    render(<StatefulControls onChange={vi.fn()} />)

    expect(likeControl().tagName).toBe('BUTTON')
    expect(dislikeControl().tagName).toBe('BUTTON')
    fireEvent.click(dislikeControl())
    expect(reasonControl('inaccurate').tagName).toBe('BUTTON')
  })

  it('opens the tooltip for keyboard focus and describes the control with it', async () => {
    render(<StatefulControls onChange={vi.fn()} />)
    const like = likeControl()
    expect(like.getAttribute('aria-describedby')).toBeNull()

    fireEvent.keyDown(like, { key: 'Tab' })
    like.focus()

    const tooltip = await waitFor(() => screen.getByRole('tooltip'), {
      timeout: 3000,
    })
    expect(like.getAttribute('aria-describedby')).toBe(tooltip.id)
  })

  it('opens the tooltip for keyboard focus on the dislike control as well', async () => {
    render(<StatefulControls onChange={vi.fn()} />)
    const dislike = dislikeControl()

    fireEvent.keyDown(dislike, { key: 'Tab' })
    dislike.focus()

    const tooltip = await waitFor(() => screen.getByRole('tooltip'), {
      timeout: 3000,
    })
    expect(dislike.getAttribute('aria-describedby')).toBe(tooltip.id)
  })

  it('closes the tooltip and drops the description when keyboard focus leaves', async () => {
    render(<StatefulControls onChange={vi.fn()} />)
    const like = likeControl()

    fireEvent.keyDown(like, { key: 'Tab' })
    like.focus()
    await waitFor(() => screen.getByRole('tooltip'), { timeout: 3000 })

    like.blur()

    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull(), {
      timeout: 3000,
    })
    expect(like.getAttribute('aria-describedby')).toBeNull()
  })

  it('gives both rating controls an accessible name and a pressed state', () => {
    render(<StatefulControls onChange={vi.fn()} />)

    for (const control of [likeControl(), dislikeControl()]) {
      expect(control.getAttribute('aria-label')).toBeTruthy()
      expect(control.getAttribute('aria-pressed')).toBe('false')
    }
  })

  it('moves focus into the reason menu when a dislike is set', async () => {
    const onChange = vi.fn()
    render(<StatefulControls onChange={onChange} />)
    dislikeControl().focus()

    fireEvent.click(dislikeControl())

    await waitFor(() =>
      expect(document.activeElement).toBe(reasonControl('inaccurate')),
    )
  })

  it('returns focus to the dislike control when the reason menu closes with Escape', async () => {
    render(<StatefulControls onChange={vi.fn()} />)
    dislikeControl().focus()
    fireEvent.click(dislikeControl())
    await waitFor(() =>
      expect(document.activeElement).toBe(reasonControl('inaccurate')),
    )

    fireEvent.keyDown(document, { key: 'Escape' })

    await waitFor(() => expect(document.activeElement).toBe(dislikeControl()))
  })

  it('returns focus to the dislike control after a reason is chosen', async () => {
    const onChange = vi.fn()
    render(<StatefulControls onChange={onChange} />)
    dislikeControl().focus()
    fireEvent.click(dislikeControl())
    await waitFor(() =>
      expect(document.activeElement).toBe(reasonControl('inaccurate')),
    )

    fireEvent.click(reasonControl('unclear'))

    expect(onChange).toHaveBeenLastCalledWith({
      rating: 'dislike',
      reason: 'unclear',
    })
    await waitFor(() => expect(document.activeElement).toBe(dislikeControl()))
  })
})
