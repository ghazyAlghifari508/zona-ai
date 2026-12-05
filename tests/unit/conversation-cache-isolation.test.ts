import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'
import {
  conversationMessagesQueryKey,
  reconcileConversationMessages,
  shouldAcceptServerSnapshot,
  shouldSeedConversationMessages,
} from '../../src/lib/chat/conversation-messages'

type Message = Parameters<typeof reconcileConversationMessages>[0][number]

const message = (id: string, content: string): Message => ({
  id,
  role: 'user',
  content,
})

describe('conversation message cache isolation', () => {
  it('does not let a late conversation-A snapshot replace conversation B', () => {
    const queryClient = new QueryClient()
    const conversationA = conversationMessagesQueryKey('conversation-a', 'user')
    const conversationB = conversationMessagesQueryKey('conversation-b', 'user')
    queryClient.setQueryData(conversationB, [message('b-message', 'History B')])

    queryClient.setQueryData(conversationA, [
      message('a-message', 'Late response A'),
    ])

    expect(queryClient.getQueryData(conversationB)).toEqual([
      message('b-message', 'History B'),
    ])
  })

  it('keeps the A→B→A history after the first A conversation received messages', () => {
    const queryClient = new QueryClient()
    const keyA = conversationMessagesQueryKey('conversation-a', 'user')
    const keyB = conversationMessagesQueryKey('conversation-b', 'user')

    const emptyLoaderSnapshot = queryClient.getQueryData<Message[]>(keyA)
    expect(shouldSeedConversationMessages(emptyLoaderSnapshot, [])).toBe(true)

    const persistedA = [
      message('a-user', 'Question A'),
      { id: 'a-assistant', role: 'assistant' as const, content: 'Answer A' },
    ]
    queryClient.setQueryData(keyA, persistedA)

    queryClient.setQueryData(keyB, [message('b-user', 'Question B')])

    const loaderSnapshotOnReturn = persistedA
    const cachedOnReturn = queryClient.getQueryData<Message[]>(keyA)
    expect(
      shouldSeedConversationMessages(cachedOnReturn, loaderSnapshotOnReturn),
    ).toBe(false)
    expect(queryClient.getQueryData(keyA)).toHaveLength(2)
    expect(queryClient.getQueryData(keyA)).toEqual(persistedA)
    expect(queryClient.getQueryData(keyB)).toHaveLength(1)
  })

  it('does not accept a response that started before a newer committed snapshot', () => {
    expect(
      shouldAcceptServerSnapshot({
        requestStartedAt: 100,
        cacheUpdatedAt: 150,
        force: false,
      }),
    ).toBe(false)
    expect(
      shouldAcceptServerSnapshot({
        requestStartedAt: 200,
        cacheUpdatedAt: 150,
        force: false,
      }),
    ).toBe(true)
    expect(
      shouldAcceptServerSnapshot({
        requestStartedAt: 100,
        cacheUpdatedAt: 150,
        force: true,
      }),
    ).toBe(true)
  })

  it('replaces a stale empty cache with a non-empty authoritative loader snapshot', () => {
    const persisted = [message('persisted', 'Real history')]

    expect(shouldSeedConversationMessages([], persisted)).toBe(true)
    expect(shouldSeedConversationMessages(undefined, persisted)).toBe(true)
    expect(shouldSeedConversationMessages(persisted, [])).toBe(false)
  })

  it('keeps the authoritative empty snapshot only when no active local stream exists', () => {
    const current = [message('message', 'Persisted')]

    expect(reconcileConversationMessages([], current)).toEqual([])
    expect(
      reconcileConversationMessages(
        [],
        [
          {
            id: 'optimistic',
            role: 'assistant',
            content: 'partial',
            streaming: true,
          },
        ],
      ),
    ).toHaveLength(1)
  })
})
