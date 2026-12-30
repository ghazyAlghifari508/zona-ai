import type { ChatMessage } from '@/components/chat/MessageList'
import { hasResponseOutput } from '../generative-ui/parts'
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
  const existingByComparisonId = new Map<string, ChatMessage>()
  const existingIndexById = new Map<string, number>()

  for (let index = 0; index < current.length; index += 1) {
    const message = current[index]
    existingById.set(message.id, message)
    existingIndexById.set(message.id, index)
    if (message.generationRunId) {
      existingByGenerationRunId.set(message.generationRunId, message)
    }
    if (message.comparisonRunId) {
      existingByComparisonId.set(message.comparisonRunId, message)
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
    const groupMatch = message.comparisonRunId
      ? existingByComparisonId.get(message.comparisonRunId)
      : undefined
    const matched = genMatch ?? compareMatch ?? groupMatch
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

type CompareColumn = NonNullable<ChatMessage['compareGenerations']>[number]

function isActiveStatus(status: string): boolean {
  return ACTIVE_GENERATION_STATUSES.includes(
    status as (typeof ACTIVE_GENERATION_STATUSES)[number],
  )
}

/**
 * The message this client is streaming stands in for its persisted copy: the
 * server stores no output until a run settles.
 */
function keepLiveMessages(
  persisted: ChatMessage[],
  current: ChatMessage[],
): ChatMessage[] {
  const live = current.filter((message) => message.liveStream)
  if (live.length === 0) return persisted
  const placed = new Set<ChatMessage>()
  return persisted.flatMap((message) => {
    const ids = correlatedGenerationIds(message)
    const owner = live.find(
      (candidate) =>
        candidate.id === message.id ||
        (message.comparisonRunId &&
          candidate.comparisonRunId === message.comparisonRunId) ||
        correlatedGenerationIds(candidate).some((id) => ids.includes(id)),
    )
    if (!owner) return [message]
    if (placed.has(owner)) return []
    placed.add(owner)
    return [owner]
  })
}

function preserveMessageOutput(
  persisted: ChatMessage,
  local: ChatMessage,
): ChatMessage {
  if (local.streaming || local.artifactStatus || persisted.artifact) {
    return persisted
  }
  const failed = Boolean(local.errorMessage)
  const hasLocalOutput = hasResponseOutput(local)
  const localOutcome = {
    errorCode: local.errorCode,
    errorMessage: local.errorMessage,
    onRetry: local.onRetry,
  }
  // The server has not stored its verdict yet: this client's is newer.
  if (persisted.streaming) {
    if (!failed && !hasLocalOutput && !local.cancelled) return persisted
    return {
      ...persisted,
      ...localOutcome,
      streaming: false,
      cancelled: local.cancelled,
      content: local.content,
      contentParts: local.contentParts,
    }
  }
  // A stored verdict without the output means persisting it failed.
  if (hasLocalOutput && !hasResponseOutput(persisted)) {
    return {
      ...persisted,
      content: local.content,
      contentParts: local.contentParts,
      errorCode: local.errorCode ?? persisted.errorCode,
      errorMessage: local.errorMessage ?? persisted.errorMessage,
      onRetry: local.onRetry,
      unsaved: true,
    }
  }
  // A lost connection reads as a stop on the server.
  if (persisted.cancelled && failed) {
    return { ...persisted, ...localOutcome, cancelled: false }
  }
  if (persisted.errorMessage && local.onRetry) {
    return { ...persisted, onRetry: local.onRetry }
  }
  return persisted
}

function preserveColumnOutput(
  persisted: CompareColumn,
  local: CompareColumn,
): CompareColumn {
  if (isActiveStatus(local.status) || persisted.artifact) return persisted
  if (isActiveStatus(persisted.status)) {
    return {
      ...persisted,
      status: local.status,
      content: local.content,
      contentParts: local.contentParts,
      error: local.error,
    }
  }
  if (hasResponseOutput(local) && !hasResponseOutput(persisted)) {
    return {
      ...persisted,
      status: local.status === 'completed' ? persisted.status : local.status,
      content: local.content,
      contentParts: local.contentParts,
      error: local.error ?? persisted.error,
      unsaved: true,
    }
  }
  if (persisted.status === 'cancelled' && local.status === 'failed') {
    return { ...persisted, status: local.status, error: local.error }
  }
  return persisted
}

/**
 * A snapshot can trail the stream this client already read, or lack output the
 * server failed to store. Neither may erase what the reader has seen.
 */
function keepLocalOutput(
  persisted: ChatMessage[],
  current: ChatMessage[],
): ChatMessage[] {
  const localByRunId = new Map<string, ChatMessage>()
  const localColumns = new Map<string, CompareColumn>()
  for (const message of current) {
    if (message.role !== 'assistant') continue
    if (message.generationRunId) {
      localByRunId.set(message.generationRunId, message)
    }
    for (const column of message.compareGenerations ?? []) {
      localColumns.set(column.serverGenerationId ?? column.id, column)
    }
  }
  return persisted.map((message) => {
    if (message.compareGenerations) {
      let changed = false
      const columns = message.compareGenerations.map((column) => {
        const local = localColumns.get(column.serverGenerationId ?? column.id)
        if (!local || local === column) return column
        const kept = preserveColumnOutput(column, local)
        const clientKey = local.clientKey ?? local.id
        const keyed =
          clientKey === kept.id && !kept.clientKey
            ? kept
            : { ...kept, clientKey }
        changed ||= keyed !== column
        return keyed
      })
      return changed
        ? {
            ...message,
            compareGenerations: columns,
            streaming: columns.some((column) => isActiveStatus(column.status)),
          }
        : message
    }
    const local = message.generationRunId
      ? localByRunId.get(message.generationRunId)
      : undefined
    return local && local !== message
      ? preserveMessageOutput(message, local)
      : message
  })
}

export function reconcileConversationMessages(
  snapshot: ChatMessage[],
  current: ChatMessage[],
): ChatMessage[] {
  if (snapshot.length === 0 && hasActiveGeneration(current)) return current
  const persisted = keepLocalOutput(
    keepLiveMessages(snapshot, current),
    current,
  )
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
        message.liveStream ||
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
