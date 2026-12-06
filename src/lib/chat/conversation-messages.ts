import type { ChatMessage } from '@/components/chat/MessageList'
import {
  NEUTRAL_RESPONSE_RATING,
  type ResponseRatingState,
} from './response-rating'

export type ConversationViewState = 'loading' | 'ready' | 'error'

export function conversationMessagesQueryKey(
  conversationId: string,
  userId: string,
) {
  return ['conversation-messages', userId, conversationId] as const
}

export function getConversationViewState(input: {
  messageCount: number
  isPending: boolean
  isError: boolean
}): ConversationViewState {
  if (input.messageCount > 0) return 'ready'
  if (input.isPending) return 'loading'
  if (input.isError) return 'error'
  return 'ready'
}

export function hasActiveGeneration(
  messages: ChatMessage[] | undefined,
): boolean {
  return Boolean(
    messages?.some(
      (message) =>
        message.streaming ||
        message.compareGenerations?.some((generation) =>
          ['queued', 'preparing', 'streaming', 'generating'].includes(
            generation.status,
          ),
        ),
    ),
  )
}

export function shouldSeedConversationMessages(
  cached: ChatMessage[] | undefined,
  loaded: ChatMessage[],
): boolean {
  return cached === undefined || (cached.length === 0 && loaded.length > 0)
}

export function shouldAcceptServerSnapshot(input: {
  requestStartedAt: number
  cacheUpdatedAt: number | undefined
  force: boolean
}): boolean {
  if (input.force) return true
  if (input.cacheUpdatedAt === undefined) return true
  return input.cacheUpdatedAt < input.requestStartedAt
}

export function upsertConversationMessage(
  messages: ChatMessage[],
  message: ChatMessage,
): ChatMessage[] {
  const index = messages.findIndex((current) => current.id === message.id)
  if (index < 0) return [...messages, message]
  return messages.map((current) =>
    current.id === message.id ? message : current,
  )
}

export function reconcileConversationMessages(
  persisted: ChatMessage[],
  current: ChatMessage[],
): ChatMessage[] {
  if (persisted.length === 0 && hasActiveGeneration(current)) return current
  const persistedIds = new Set(persisted.map((message) => message.id))
  const persistedGenerationIds = new Set(
    persisted.flatMap((message) => [
      ...(message.generationRunId ? [message.generationRunId] : []),
      ...(message.compareGenerations ?? []).flatMap((generation) => [
        generation.id,
        ...(generation.serverGenerationId
          ? [generation.serverGenerationId]
          : []),
      ]),
    ]),
  )
  return [
    ...persisted,
    ...current.filter((message) => {
      if (persistedIds.has(message.id)) return false
      if (
        message.generationRunId &&
        persistedGenerationIds.has(message.generationRunId)
      ) {
        return false
      }
      if (
        message.compareGenerations?.some((generation) =>
          persistedGenerationIds.has(
            generation.serverGenerationId ?? generation.id,
          ),
        )
      ) {
        return false
      }
      return (
        message.streaming ||
        message.artifactStatus === 'preparing' ||
        Boolean(
          message.compareGenerations?.some((generation) =>
            ['queued', 'preparing', 'streaming', 'generating'].includes(
              generation.status,
            ),
          ),
        )
      )
    }),
  ]
}

export function applyResponseRatingToMessages(
  messages: ChatMessage[],
  generationRunId: string,
  state: ResponseRatingState,
): ChatMessage[] {
  return messages.map((message) => {
    const isSingleResponse = message.generationRunId === generationRunId
    const hasCompareResponse = Boolean(
      message.compareGenerations?.some(
        (generation) => generation.serverGenerationId === generationRunId,
      ),
    )
    if (!isSingleResponse && !hasCompareResponse) return message
    return {
      ...message,
      ...(isSingleResponse ? { responseRating: state } : {}),
      ...(hasCompareResponse && message.compareGenerations
        ? {
            compareGenerations: message.compareGenerations.map((generation) =>
              generation.serverGenerationId === generationRunId
                ? { ...generation, responseRating: state }
                : generation,
            ),
          }
        : {}),
    }
  })
}

export function findResponseRating(
  messages: ChatMessage[] | undefined,
  generationRunId: string,
): ResponseRatingState {
  for (const message of messages ?? []) {
    if (message.generationRunId === generationRunId) {
      return message.responseRating ?? NEUTRAL_RESPONSE_RATING
    }
    const generation = message.compareGenerations?.find(
      (item) => item.serverGenerationId === generationRunId,
    )
    if (generation) return generation.responseRating ?? NEUTRAL_RESPONSE_RATING
  }
  return NEUTRAL_RESPONSE_RATING
}

export function applyPendingResponseRatings(
  messages: ChatMessage[],
  pending: ReadonlyArray<{
    generationRunId: string
    state: ResponseRatingState
  }>,
): ChatMessage[] {
  return pending.reduce(
    (current, rating) =>
      applyResponseRatingToMessages(
        current,
        rating.generationRunId,
        rating.state,
      ),
    messages,
  )
}
