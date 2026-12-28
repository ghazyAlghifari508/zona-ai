import { and, count, eq } from 'drizzle-orm'
import { type DatabaseTransaction, db } from '../../lib/db/index'
import { conversations, messages } from '../../lib/db/schema'
import { authoritativeNow } from '../../lib/pricing/clock'
import {
  ConversationLimitError,
  type ConversationLimitState,
  evaluateConversationLimit,
} from '../../lib/pricing/conversation-limits'
import type { PlanId } from '../../lib/pricing/plans'
import { AppError } from '../../lib/utils/errors'
import { resolveAccountEntitlement } from './entitlement'

if (typeof window !== 'undefined') {
  throw new Error('src/server/core/conversation-limits.ts is server-only')
}

export async function countConversationUserMessages(
  conversationId: string,
  tx?: DatabaseTransaction,
): Promise<number> {
  const [row] = await (tx ?? db)
    .select({ value: count() })
    .from(messages)
    .where(
      and(
        eq(messages.conversationId, conversationId),
        eq(messages.role, 'user'),
      ),
    )
  return Number(row?.value ?? 0)
}

export async function checkConversationMessageLimit({
  conversationId,
  userId,
  planId,
}: {
  conversationId: string
  userId: string
  planId: PlanId
}): Promise<{
  conversation: typeof conversations.$inferSelect
  limitState: ConversationLimitState
}> {
  const [conversation] = await db
    .select()
    .from(conversations)
    .where(eq(conversations.id, conversationId))
    .limit(1)
  if (!conversation || conversation.userId !== userId) {
    throw new AppError('Forbidden', 403, 'ERR-003')
  }
  const userMessageCount = await countConversationUserMessages(conversationId)
  const limitState = evaluateConversationLimit({ planId, userMessageCount })
  if (limitState.status === 'reached') {
    throw new ConversationLimitError(limitState)
  }
  return { conversation, limitState }
}

/**
 * Serializes concurrent message acceptance on the same conversation row and
 * resolves the user's effective plan inside the same transaction.
 */
export async function assertConversationMessageLimit({
  tx,
  conversationId,
  userId,
  now,
}: {
  tx: DatabaseTransaction
  conversationId: string
  userId: string
  now?: Date
}): Promise<{
  conversation: typeof conversations.$inferSelect
  limitState: ConversationLimitState
  effectivePlanId: PlanId
}> {
  const [conversation] = await tx
    .select()
    .from(conversations)
    .where(eq(conversations.id, conversationId))
    .for('update')
  if (!conversation || conversation.userId !== userId) {
    throw new AppError('Forbidden', 403, 'ERR-003')
  }
  const entitlement = await resolveAccountEntitlement(userId, {
    tx,
    now: now ?? authoritativeNow(),
  })
  const userMessageCount = await countConversationUserMessages(
    conversationId,
    tx,
  )
  const limitState = evaluateConversationLimit({
    planId: entitlement.planId,
    userMessageCount,
  })
  if (limitState.status === 'reached') {
    throw new ConversationLimitError(limitState)
  }
  return {
    conversation,
    limitState,
    effectivePlanId: entitlement.planId,
  }
}
