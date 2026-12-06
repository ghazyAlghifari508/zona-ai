import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ResponseRatingControls } from '../../src/components/chat/ResponseRatingControls'
import {
  NEUTRAL_RESPONSE_RATING,
  type ResponseRatingState,
} from '../../src/lib/chat/response-rating'

const TEST_ID = 'response-rating-fixture'
const FIXTURE_GENERATION = '82000000-0000-4000-8000-000000000001'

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
  initial,
  onChange,
}: {
  initial: ResponseRatingState
  onChange: (next: ResponseRatingState) => void
}) {
  const [state, setState] = useState(initial)
  return (
    <ResponseRatingControls
      testId={TEST_ID}
      generationRunId={FIXTURE_GENERATION}
      state={state}
      onChange={(next) => {
        onChange(next)
        setState(next)
      }}
    />
  )
}

function renderControls(
  initial: ResponseRatingState = NEUTRAL_RESPONSE_RATING,
) {
  const onChange = vi.fn()
  render(<StatefulControls initial={initial} onChange={onChange} />)
  return { onChange }
}

function likeControl() {
  return screen.getByTestId(`${TEST_ID}-like`)
}

function dislikeControl() {
  return screen.getByTestId(`${TEST_ID}-dislike`)
}

function reasonControl(reason: string) {
  return screen.queryByTestId(`${TEST_ID}-reason-${reason}`)
}

function isPressed(element: HTMLElement) {
  return element.getAttribute('aria-pressed') === 'true'
}

describe('response rating controls', () => {
  it('shows both controls unpressed for a response without a rating', () => {
    renderControls()

    expect(isPressed(likeControl())).toBe(false)
    expect(isPressed(dislikeControl())).toBe(false)
  })

  it('shows a stored like as pressed', () => {
    renderControls({ rating: 'like', reason: null })

    expect(isPressed(likeControl())).toBe(true)
    expect(isPressed(dislikeControl())).toBe(false)
  })

  it('requests a like from a neutral response', () => {
    const { onChange } = renderControls()

    fireEvent.click(likeControl())

    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith({ rating: 'like', reason: null })
    expect(isPressed(likeControl())).toBe(true)
  })

  it('cancels a like when the liked control is pressed again', () => {
    const { onChange } = renderControls({ rating: 'like', reason: null })

    fireEvent.click(likeControl())

    expect(onChange).toHaveBeenCalledWith(NEUTRAL_RESPONSE_RATING)
    expect(isPressed(likeControl())).toBe(false)
  })

  it('switches a like into a dislike and offers the optional reason menu', () => {
    const { onChange } = renderControls({ rating: 'like', reason: null })

    fireEvent.click(dislikeControl())

    expect(onChange).toHaveBeenCalledWith({ rating: 'dislike', reason: null })
    expect(reasonControl('inaccurate')).not.toBeNull()
  })

  it('stores the chosen reason on the dislike and closes the reason menu', () => {
    const { onChange } = renderControls()
    fireEvent.click(dislikeControl())

    fireEvent.click(reasonControl('inaccurate') as HTMLElement)

    expect(onChange).toHaveBeenLastCalledWith({
      rating: 'dislike',
      reason: 'inaccurate',
    })
    expect(reasonControl('inaccurate')).toBeNull()
    expect(isPressed(dislikeControl())).toBe(true)
  })

  it('keeps the dislike without a reason when the reason menu is dismissed', () => {
    const { onChange } = renderControls()
    fireEvent.click(dislikeControl())

    fireEvent.keyDown(document, { key: 'Escape' })

    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith({ rating: 'dislike', reason: null })
    expect(reasonControl('inaccurate')).toBeNull()
    expect(isPressed(dislikeControl())).toBe(true)
  })

  it('cancels a dislike without opening the reason menu', () => {
    const { onChange } = renderControls({
      rating: 'dislike',
      reason: 'unclear',
    })

    fireEvent.click(dislikeControl())

    expect(onChange).toHaveBeenCalledWith(NEUTRAL_RESPONSE_RATING)
    expect(reasonControl('inaccurate')).toBeNull()
    expect(isPressed(dislikeControl())).toBe(false)
  })

  it('does not open the reason menu for a dislike restored from history', () => {
    renderControls({ rating: 'dislike', reason: 'unclear' })

    expect(isPressed(dislikeControl())).toBe(true)
    expect(reasonControl('inaccurate')).toBeNull()
  })

  it('switches a dislike into a like and drops the stored reason', () => {
    const { onChange } = renderControls({
      rating: 'dislike',
      reason: 'unclear',
    })

    fireEvent.click(likeControl())

    expect(onChange).toHaveBeenCalledWith({ rating: 'like', reason: null })
    expect(isPressed(likeControl())).toBe(true)
    expect(isPressed(dislikeControl())).toBe(false)
  })
})
