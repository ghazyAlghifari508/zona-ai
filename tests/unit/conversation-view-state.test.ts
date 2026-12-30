import { describe, expect, it } from 'vitest'
import {
  conversationMessagesQueryKey,
  getConversationViewState,
  hasActiveGeneration,
  reconcileConversationMessages,
  shouldSeedConversationMessages,
  upsertConversationMessage,
} from '../../src/lib/chat/conversation-messages'

describe('conversation view state', () => {
  it('keeps an unconfirmed empty snapshot in loading state', () => {
    expect(
      getConversationViewState({
        messageCount: 0,
        isPending: true,
        isError: false,
      }),
    ).toBe('loading')
    expect(
      getConversationViewState({
        messageCount: 0,
        isPending: false,
        isError: false,
      }),
    ).toBe('ready')
  })

  it('reports a confirmed empty conversation as ready for the empty workspace', () => {
    expect(
      getConversationViewState({
        messageCount: 0,
        isPending: false,
        isError: false,
      }),
    ).toBe('ready')
  })

  it('never replaces an existing history with a loading or empty state', () => {
    expect(
      getConversationViewState({
        messageCount: 2,
        isPending: false,
        isFetching: true,
        isError: false,
      }),
    ).toBe('ready')
    expect(
      getConversationViewState({
        messageCount: 2,
        isPending: false,
        isFetching: false,
        isError: true,
      }),
    ).toBe('ready')
  })

  it('reports an error when there is no message history to render', () => {
    expect(
      getConversationViewState({
        messageCount: 0,
        isPending: false,
        isFetching: false,
        isError: true,
      }),
    ).toBe('error')
  })

  it('scopes message query keys by owner and conversation', () => {
    expect(conversationMessagesQueryKey('conversation-a', 'user-a')).toEqual([
      'conversation-messages',
      'user-a',
      'conversation-a',
    ])
    expect(
      conversationMessagesQueryKey('conversation-a', 'user-a'),
    ).not.toEqual(conversationMessagesQueryKey('conversation-a', 'user-b'))
    expect(
      conversationMessagesQueryKey('conversation-a', 'user-a'),
    ).not.toEqual(conversationMessagesQueryKey('conversation-b', 'user-a'))
  })

  it('uses a conversation identity key to isolate query cache state', () => {
    const keyA = conversationMessagesQueryKey('conversation-a', 'user-a')
    const keyB = conversationMessagesQueryKey('conversation-b', 'user-a')
    const otherUser = conversationMessagesQueryKey('conversation-a', 'user-b')

    expect(keyA).toEqual(['conversation-messages', 'user-a', 'conversation-a'])
    expect(keyA).not.toEqual(keyB)
    expect(keyA).not.toEqual(otherUser)
  })

  it('preserves an optimistic generation while replacing the stale empty snapshot', () => {
    const current = [
      { id: 'local-user', role: 'user' as const, content: 'Prompt' },
      {
        id: 'local-assistant',
        role: 'assistant' as const,
        content: 'partial',
        streaming: true,
      },
    ]
    const persisted = [
      { id: 'server-user', role: 'user' as const, content: 'Prompt' },
      { id: 'server-assistant', role: 'assistant' as const, content: 'Answer' },
    ]

    // The persisted prompt keeps the optimistic key, so its row never remounts.
    expect(reconcileConversationMessages(persisted, current)).toEqual([
      { ...persisted[0], clientKey: 'local-user' },
      persisted[1],
      current[1],
    ])
    expect(reconcileConversationMessages(persisted, current)).toHaveLength(3)
    expect(reconcileConversationMessages([], current)).toEqual(current)
    expect(reconcileConversationMessages([], persisted)).toEqual([])
  })

  it('deduplicates optimistic generation by server generation ID', () => {
    const current = [
      {
        id: 'temporary-message',
        role: 'assistant' as const,
        content: 'answer',
        generationRunId: 'generation-id',
        streaming: true,
      },
    ]
    const persisted = [
      {
        id: 'persisted-message',
        role: 'assistant' as const,
        content: 'answer',
        generationRunId: 'generation-id',
      },
    ]

    expect(reconcileConversationMessages(persisted, current)).toEqual([
      { ...persisted[0], clientKey: 'temporary-message' },
    ])
  })

  it('keeps a single loading bubble while an optimistic generation awaits its server id', () => {
    const current = [
      { id: 'local-user', role: 'user' as const, content: 'hi' },
      {
        id: 'local-assistant',
        role: 'assistant' as const,
        content: '',
        streaming: true,
      },
    ]
    const persisted = [
      { id: 'server-user', role: 'user' as const, content: 'hi' },
      {
        id: 'server-assistant',
        role: 'assistant' as const,
        content: '',
        streaming: true,
        generationRunId: 'generation-id',
      },
    ]

    const result = reconcileConversationMessages(persisted, current)

    expect(
      result.filter((message) => message.role === 'assistant'),
    ).toHaveLength(1)
    expect(result).toEqual([
      { ...persisted[0], clientKey: 'local-user' },
      current[1],
    ])
  })

  it('keeps streamed content over an empty persisted placeholder of the same generation', () => {
    const current = [
      {
        id: 'local-assistant',
        role: 'assistant' as const,
        content: 'partial answer',
        streaming: true,
        generationRunId: 'generation-id',
      },
    ]
    const persisted = [
      { id: 'server-user', role: 'user' as const, content: 'hi' },
      {
        id: 'server-assistant',
        role: 'assistant' as const,
        content: '',
        streaming: true,
        generationRunId: 'generation-id',
      },
    ]

    expect(reconcileConversationMessages(persisted, current)).toEqual([
      persisted[0],
      current[0],
    ])
  })

  it('keeps a single compare loading group while its server ids are unknown', () => {
    const current = [
      {
        id: 'local-compare',
        role: 'assistant' as const,
        content: '',
        streaming: true,
        compareGenerations: [
          {
            id: 'local-generation',
            modelId: 'model-a',
            status: 'streaming',
            content: '',
          },
        ],
      },
    ]
    const persisted = [
      {
        id: 'server-compare',
        role: 'assistant' as const,
        content: '',
        streaming: true,
        compareGenerations: [
          {
            id: 'server-generation',
            serverGenerationId: 'server-generation',
            modelId: 'model-a',
            status: 'streaming',
            content: '',
          },
        ],
      },
    ]

    const result = reconcileConversationMessages(persisted, current)

    expect(
      result.filter((message) => message.role === 'assistant'),
    ).toHaveLength(1)
    expect(result).toEqual([current[0]])
  })

  it('preserves each response client key when a compare snapshot replaces optimistic IDs', () => {
    const current = [
      {
        id: 'local-compare',
        role: 'assistant' as const,
        content: '',
        comparisonRunId: 'comparison',
        compareGenerations: [
          {
            id: 'server-a',
            clientKey: 'local-a',
            serverGenerationId: 'server-a',
            modelId: 'model-a',
            status: 'failed',
            content: '',
          },
          {
            id: 'local-b',
            serverGenerationId: 'server-b',
            modelId: 'model-b',
            status: 'cancelled',
            content: '',
          },
        ],
      },
    ]
    const persisted = [
      {
        id: 'server-compare',
        role: 'assistant' as const,
        content: '',
        comparisonRunId: 'comparison',
        compareGenerations: [
          {
            id: 'server-a',
            serverGenerationId: 'server-a',
            modelId: 'model-a',
            status: 'failed',
            content: '',
          },
          {
            id: 'server-b',
            serverGenerationId: 'server-b',
            modelId: 'model-b',
            status: 'cancelled',
            content: '',
          },
        ],
      },
    ]
    const reconciled = reconcileConversationMessages(persisted, current)
    expect(reconciled).toHaveLength(1)
    expect(reconciled[0].clientKey).toBe('local-compare')
    expect(
      reconciled[0].compareGenerations?.map((generation) => [
        generation.id,
        generation.clientKey,
      ]),
    ).toEqual([
      ['server-a', 'local-a'],
      ['server-b', 'local-b'],
    ])
    expect(
      reconcileConversationMessages(persisted, reconciled)[0]
        .compareGenerations,
    ).toEqual(reconciled[0].compareGenerations)
  })

  it('replaces only absent or empty cached data with a non-empty loader snapshot', () => {
    const history = [
      { id: 'message', role: 'user' as const, content: 'Persisted' },
    ]

    expect(shouldSeedConversationMessages(undefined, history)).toBe(true)
    expect(shouldSeedConversationMessages([], history)).toBe(true)
    expect(shouldSeedConversationMessages(history, [])).toBe(false)
    expect(shouldSeedConversationMessages(history, history)).toBe(false)
  })

  it('reconciles one stable message ID without duplicating the message', () => {
    const initial = [
      { id: 'server-id', role: 'assistant' as const, content: 'partial' },
    ]
    const complete = {
      id: 'server-id',
      role: 'assistant' as const,
      content: 'complete',
    }

    expect(upsertConversationMessage(initial, complete)).toEqual([complete])
    expect(
      upsertConversationMessage(initial, complete).filter(
        (message) => message.id === 'server-id',
      ),
    ).toHaveLength(1)
  })

  it('detects active and in-progress artifact generation state', () => {
    expect(
      hasActiveGeneration([
        { compareGenerations: [{ status: 'completed' }, { status: 'failed' }] },
      ]),
    ).toBe(false)
    expect(
      hasActiveGeneration([
        {
          compareGenerations: [
            { status: 'completed' },
            { status: 'streaming' },
          ],
        },
      ]),
    ).toBe(true)
    expect(hasActiveGeneration([{ streaming: true }])).toBe(true)
    expect(hasActiveGeneration(undefined)).toBe(false)
  })
})
