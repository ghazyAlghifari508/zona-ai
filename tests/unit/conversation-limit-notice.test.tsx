import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ConversationLimitNotice } from '../../src/components/chat/ConversationLimitNotice'
import { evaluateConversationLimit } from '../../src/lib/pricing/conversation-limits'

afterEach(() => {
  cleanup()
})

describe('ConversationLimitNotice', () => {
  it('renders nothing below the warning threshold', () => {
    const state = evaluateConversationLimit({
      planId: 'free',
      userMessageCount: 26,
    })
    const { container } = render(
      <ConversationLimitNotice
        state={state}
        onNewChat={vi.fn()}
        onViewPlans={vi.fn()}
      />,
    )
    expect(container.firstChild).toBeNull()
  })

  it('renders remaining count warning and new-chat action when approaching limit', () => {
    const onNewChat = vi.fn()
    const onViewPlans = vi.fn()
    const state = evaluateConversationLimit({
      planId: 'free',
      userMessageCount: 27,
    })
    render(
      <ConversationLimitNotice
        state={state}
        onNewChat={onNewChat}
        onViewPlans={onViewPlans}
      />,
    )

    const warning = screen.getByTestId('conversation-limit-warning')
    expect(warning.textContent).toContain('3 pesan tersisa')
    expect(screen.queryByTestId('conversation-limit-view-plans')).toBeNull()
    fireEvent.click(screen.getByTestId('conversation-limit-new-chat'))
    expect(onNewChat).toHaveBeenCalledTimes(1)
    expect(onViewPlans).not.toHaveBeenCalled()
  })

  it('renders both actions for Free and Pro when limit is reached', () => {
    const onNewChat = vi.fn()
    const onViewPlans = vi.fn()
    const state = evaluateConversationLimit({
      planId: 'free',
      userMessageCount: 30,
    })
    render(
      <ConversationLimitNotice
        state={state}
        onNewChat={onNewChat}
        onViewPlans={onViewPlans}
      />,
    )

    expect(screen.getByTestId('conversation-limit-reached')).toBeTruthy()
    fireEvent.click(screen.getByTestId('conversation-limit-new-chat'))
    fireEvent.click(screen.getByTestId('conversation-limit-view-plans'))
    expect(onNewChat).toHaveBeenCalledTimes(1)
    expect(onViewPlans).toHaveBeenCalledTimes(1)
  })

  it('omits upgrade action and upgrade copy for Ultra users at the limit', () => {
    const state = evaluateConversationLimit({
      planId: 'ultra',
      userMessageCount: 200,
    })
    render(
      <ConversationLimitNotice
        state={state}
        onNewChat={vi.fn()}
        onViewPlans={vi.fn()}
      />,
    )

    const reached = screen.getByTestId('conversation-limit-reached')
    expect(reached.textContent).not.toContain('upgrade')
    expect(screen.queryByTestId('conversation-limit-view-plans')).toBeNull()
    expect(screen.getByTestId('conversation-limit-new-chat')).toBeTruthy()
  })
})
