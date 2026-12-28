import { ZonaApiError } from '../utils/errors'
import { getPlanById, type PlanId, planRank, pricingPlans } from './plans'

export const CONVERSATION_LIMIT_WARNING_RATIO = 0.9
export const CONVERSATION_LIMIT_ERROR_CODE = 'ERR-023'

export type ConversationLimitStatus = 'normal' | 'approaching' | 'reached'

export interface ConversationLimitState {
  planId: PlanId
  limit: number
  userMessageCount: number
  remaining: number
  warningThreshold: number
  status: ConversationLimitStatus
  canUpgrade: boolean
}

const MAX_PLAN_RANK = Math.max(...pricingPlans.map((plan) => planRank(plan.id)))

export function getConversationMessageLimit(planId: PlanId): number {
  return getPlanById(planId).maxMessagesPerConversation
}

export function getConversationLimitWarningThreshold(limit: number): number {
  return Math.ceil(limit * CONVERSATION_LIMIT_WARNING_RATIO)
}

export function canUpgradeFromPlan(planId: PlanId): boolean {
  return planRank(planId) < MAX_PLAN_RANK
}

export function evaluateConversationLimit(input: {
  planId: PlanId
  userMessageCount: number
}): ConversationLimitState {
  const limit = getConversationMessageLimit(input.planId)
  const userMessageCount = Math.max(0, Math.trunc(input.userMessageCount))
  const remaining = Math.max(0, limit - userMessageCount)
  const warningThreshold = getConversationLimitWarningThreshold(limit)
  const status: ConversationLimitStatus =
    userMessageCount >= limit
      ? 'reached'
      : userMessageCount >= warningThreshold
        ? 'approaching'
        : 'normal'

  return {
    planId: input.planId,
    limit,
    userMessageCount,
    remaining,
    warningThreshold,
    status,
    canUpgrade: canUpgradeFromPlan(input.planId),
  }
}

export class ConversationLimitError extends ZonaApiError {
  readonly planId: PlanId
  readonly limit: number
  readonly userMessageCount: number
  readonly canUpgrade: boolean

  constructor(state: ConversationLimitState) {
    const plan = getPlanById(state.planId)
    super(
      `${CONVERSATION_LIMIT_ERROR_CODE}: Percakapan ini telah mencapai batas ${state.limit} pesan untuk paket ${plan.name}.`,
      CONVERSATION_LIMIT_ERROR_CODE,
      403,
      false,
    )
    this.name = 'ConversationLimitError'
    this.planId = state.planId
    this.limit = state.limit
    this.userMessageCount = state.userMessageCount
    this.canUpgrade = state.canUpgrade
  }
}

export function isConversationLimitError(error: unknown): boolean {
  if (error instanceof ConversationLimitError) return true
  if (typeof error !== 'object' || error === null) return false
  if (
    'code' in error &&
    typeof error.code === 'string' &&
    error.code === CONVERSATION_LIMIT_ERROR_CODE
  ) {
    return true
  }
  if ('name' in error && error.name === 'ConversationLimitError') {
    return true
  }
  if (
    'message' in error &&
    typeof error.message === 'string' &&
    error.message.includes(CONVERSATION_LIMIT_ERROR_CODE)
  ) {
    return true
  }
  return false
}
