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

const ACTIVE_GENERATION_STATUSES = [
  'queued',
  'preparing',
  'streaming',
  'generating',
] as const

function correlatedGenerationIds(message: ChatMessage): string[] {
  return [
    ...(message.generationRunId ? [message.generationRunId] : []),
    ...(message.compareGenerations ?? []).flatMap((generation) =>
      generation.serverGenerationId ? [generation.serverGenerationId] : [],
    ),
  ]
}

function isUncorrelatedStream(message: ChatMessage): boolean {
  if (!message.streaming) return false
  if (correlatedGenerationIds(message).length > 0) return false
  if (message.compareGenerations?.length) {
    return message.compareGenerations.some((generation) =>
      ACTIVE_GENERATION_STATUSES.includes(
        generation.status as (typeof ACTIVE_GENERATION_STATUSES)[number],
      ),
    )
  }
  return true
}

function isStreamingPlaceholder(message: ChatMessage): boolean {
  if (message.role !== 'assistant' || !message.streaming) return false
  if (message.content.trim().length > 0) return false
  if (message.artifact || message.artifactStatus) return false
  if (!message.compareGenerations?.length) return true
  return message.compareGenerations.every(
    (generation) =>
      !generation.content.trim() &&
      ACTIVE_GENERATION_STATUSES.includes(
        generation.status as (typeof ACTIVE_GENERATION_STATUSES)[number],
      ),
  )
}

function getMessageClientKey(message: ChatMessage): string {
  return message.clientKey ?? message.id
}

function getCompareGenerationIds(message: ChatMessage): string[] {
  return (message.compareGenerations ?? []).flatMap((generation) =>
    generation.serverGenerationId
      ? [generation.serverGenerationId]
      : [generation.id],
  )
}

function applyPreservedClientKeys(
  persisted: ChatMessage[],
  current: ChatMessage[],
): ChatMessage[] {
  const existingById = new Map<string, ChatMessage>()
  const existingByGenerationRunId = new Map<string, ChatMessage>()
  const existingByCompareGenId = new Map<string, ChatMessage>()
  const existingIndexById = new Map<string, number>()

  for (let index = 0; index < current.length; index += 1) {
    const message = current[index]
    existingById.set(message.id, message)
    existingIndexById.set(message.id, index)
    if (message.generationRunId) {
      existingByGenerationRunId.set(message.generationRunId, message)
    }
    for (const compareGenId of getCompareGenerationIds(message)) {
      existingByCompareGenId.set(compareGenId, message)
    }
  }

  const persistedIds = new Set(persisted.map((message) => message.id))
  const claimedClientKeys = new Set<string>()
  const matchedCurrentIndexByPersistedIndex = new Map<number, number>()

  const withAssistantKeys = persisted.map((message, index) => {
    const directMatch = existingById.get(message.id)
    if (directMatch) {
      const key = getMessageClientKey(directMatch)
      claimedClientKeys.add(key)
      const currentIndex = existingIndexById.get(directMatch.id)
      if (currentIndex !== undefined) {
        matchedCurrentIndexByPersistedIndex.set(index, currentIndex)
      }
      return directMatch.clientKey
        ? { ...message, clientKey: directMatch.clientKey }
        : message
    }

    const genMatch = message.generationRunId
      ? existingByGenerationRunId.get(message.generationRunId)
      : undefined
    const compareMatch = !genMatch
      ? getCompareGenerationIds(message)
          .map((id) => existingByCompareGenId.get(id))
          .find(Boolean)
      : undefined
    const matched = genMatch ?? compareMatch
    if (!matched) return message

    const key = getMessageClientKey(matched)
    if (claimedClientKeys.has(key)) return message
    claimedClientKeys.add(key)
    const currentIndex = existingIndexById.get(matched.id)
    if (currentIndex !== undefined) {
      matchedCurrentIndexByPersistedIndex.set(index, currentIndex)
    }
    return key === message.id ? message : { ...message, clientKey: key }
  })

  const unmatchedOptimisticUsers = current.filter(
    (message) =>
      message.role === 'user' &&
      !persistedIds.has(message.id) &&
      !claimedClientKeys.has(getMessageClientKey(message)) &&
      message.promptAccepted !== false,
  )

  return withAssistantKeys.map((message, index) => {
    if (message.role !== 'user' || message.clientKey) return message
    if (existingById.has(message.id)) return message

    const nextMatchedCurrentIndex = matchedCurrentIndexByPersistedIndex.get(
      index + 1,
    )
    if (nextMatchedCurrentIndex !== undefined && nextMatchedCurrentIndex > 0) {
      const candidate = current[nextMatchedCurrentIndex - 1]
      if (
        candidate &&
        candidate.role === 'user' &&
        !persistedIds.has(candidate.id) &&
        candidate.content === message.content
      ) {
        const key = getMessageClientKey(candidate)
        if (!claimedClientKeys.has(key)) {
          claimedClientKeys.add(key)
          return key === message.id ? message : { ...message, clientKey: key }
        }
      }
    }

    const tailCandidate = unmatchedOptimisticUsers.find((candidate) => {
      const key = getMessageClientKey(candidate)
      return (
        !claimedClientKeys.has(key) && candidate.content === message.content
      )
    })
    if (!tailCandidate) return message
    const key = getMessageClientKey(tailCandidate)
    claimedClientKeys.add(key)
    return key === message.id ? message : { ...message, clientKey: key }
  })
}

export function reconcileConversationMessages(
  persisted: ChatMessage[],
  current: ChatMessage[],
): ChatMessage[] {
  if (persisted.length === 0 && hasActiveGeneration(current)) return current
  const persistedIds = new Set(persisted.map((message) => message.id))
  const optimistic = current.filter((message) => !persistedIds.has(message.id))
  const optimisticGenerationIds = new Set(
    optimistic.flatMap(correlatedGenerationIds),
  )
  const hasUncorrelatedStream = optimistic.some(isUncorrelatedStream)
  const lastPlaceholderIndex = persisted.findLastIndex(isStreamingPlaceholder)
  const acceptedPersisted = persisted.filter((message, index) => {
    if (!isStreamingPlaceholder(message)) return true
    if (
      correlatedGenerationIds(message).some((id) =>
        optimisticGenerationIds.has(id),
      )
    ) {
      return false
    }
    return !(hasUncorrelatedStream && index === lastPlaceholderIndex)
  })
  const acceptedPersistedIds = new Set(
    acceptedPersisted.map((message) => message.id),
  )
  const persistedGenerationIds = new Set(
    acceptedPersisted.flatMap((message) => [
      ...(message.generationRunId ? [message.generationRunId] : []),
      ...(message.compareGenerations ?? []).flatMap((generation) => [
        generation.id,
        ...(generation.serverGenerationId
          ? [generation.serverGenerationId]
          : []),
      ]),
    ]),
  )
  const searchStateByGenerationId = new Map<
    string,
    {
      searchState?: ChatMessage['searchState']
      sharedSearchState?: ChatMessage['sharedSearchState']
      activity?: ChatMessage['activity']
      compareActivity?: NonNullable<
        ChatMessage['compareGenerations']
      >[number]['activity']
    }
  >()
  for (const message of current) {
    if (message.generationRunId) {
      const existing = searchStateByGenerationId.get(message.generationRunId)
      const nextSearch =
        message.searchState && message.searchState.phase !== 'idle'
          ? message.searchState
          : existing?.searchState
      const nextActivity = message.activity ?? existing?.activity
      if (nextSearch || nextActivity) {
        searchStateByGenerationId.set(message.generationRunId, {
          ...existing,
          searchState: nextSearch,
          activity: nextActivity,
        })
      }
    }
    const sharedSearch =
      message.sharedSearchState && message.sharedSearchState.phase !== 'idle'
        ? message.sharedSearchState
        : undefined
    for (const generation of message.compareGenerations ?? []) {
      const key = generation.serverGenerationId ?? generation.id
      const existing = searchStateByGenerationId.get(key)
      const nextShared = sharedSearch ?? existing?.sharedSearchState
      const nextCompareActivity =
        generation.activity ?? existing?.compareActivity
      if (nextShared || nextCompareActivity) {
        searchStateByGenerationId.set(key, {
          ...existing,
          sharedSearchState: nextShared,
          compareActivity: nextCompareActivity,
        })
      }
    }
  }
  const enrichedPersisted =
    searchStateByGenerationId.size === 0
      ? acceptedPersisted
      : acceptedPersisted.map((message) => {
          if (message.generationRunId) {
            const matched = searchStateByGenerationId.get(
              message.generationRunId,
            )
            if (matched?.searchState || matched?.activity) {
              return {
                ...message,
                ...(!message.searchState && matched.searchState
                  ? { searchState: matched.searchState }
                  : {}),
                ...(!message.activity && matched.activity
                  ? { activity: matched.activity }
                  : {}),
              }
            }
          }
          if (message.compareGenerations?.length) {
            const matchedShared = !message.sharedSearchState
              ? message.compareGenerations
                  .map(
                    (gen) =>
                      searchStateByGenerationId.get(
                        gen.serverGenerationId ?? gen.id,
                      )?.sharedSearchState,
                  )
                  .find(Boolean)
              : undefined
            let updatedCompare = false
            const nextGenerations = message.compareGenerations.map((gen) => {
              if (gen.activity) return gen
              const matchedActivity = searchStateByGenerationId.get(
                gen.serverGenerationId ?? gen.id,
              )?.compareActivity
              if (!matchedActivity) return gen
              updatedCompare = true
              return { ...gen, activity: matchedActivity }
            })
            if (matchedShared || updatedCompare) {
              return {
                ...message,
                ...(matchedShared ? { sharedSearchState: matchedShared } : {}),
                ...(updatedCompare
                  ? { compareGenerations: nextGenerations }
                  : {}),
              }
            }
          }
          return message
        })
  const keyedPersisted = applyPreservedClientKeys(enrichedPersisted, current)
  return [
    ...keyedPersisted,
    ...current.filter((message) => {
      if (acceptedPersistedIds.has(message.id)) return false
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
            ACTIVE_GENERATION_STATUSES.includes(
              generation.status as (typeof ACTIVE_GENERATION_STATUSES)[number],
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
