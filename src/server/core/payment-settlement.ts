/**
 * Server-only payment settlement primitive shared by every provider.
 * NEVER import from client code.
 */
import { and, eq, inArray, sql } from 'drizzle-orm'
import { db } from '../../lib/db/index'
import { creditTransactions, payments, users } from '../../lib/db/schema'

export type PaymentRow = typeof payments.$inferSelect

/**
 * Atomically transitions a payment to paid and grants its snapshot credits and
 * package entitlement exactly once. The guarded status update is the lock:
 * duplicate or concurrent calls see no row and grant nothing.
 */
export async function settlePaymentIfPending(params: {
  orderId: string
  midtransTransactionId?: string
  providerTransactionId?: string
  providerEventId?: string
  paymentType?: string
  settledAt: Date
}): Promise<{ creditsGranted: number; balanceAfter: number } | null> {
  return db.transaction(async (tx) => {
    const updated = await tx
      .update(payments)
      .set({
        status: 'paid',
        settledAt: params.settledAt,
        fulfilledAt: new Date(),
        ...(params.midtransTransactionId === undefined
          ? {}
          : { midtransTransactionId: params.midtransTransactionId }),
        ...(params.providerTransactionId === undefined
          ? {}
          : { providerTransactionId: params.providerTransactionId }),
        ...(params.providerEventId === undefined
          ? {}
          : { providerEventId: params.providerEventId }),
        ...(params.paymentType === undefined
          ? {}
          : { paymentType: params.paymentType }),
      })
      .where(
        and(
          eq(payments.orderId, params.orderId),
          inArray(payments.status, ['creating', 'pending']),
        ),
      )
      .returning()
    const settled = updated[0]
    if (settled === undefined) return null
    const balances = await tx
      .update(users)
      .set({
        credits: sql`${users.credits} + ${settled.creditsGranted}`,
        planId: sql`CASE
          WHEN ${users.planId} = 'ultra' OR ${settled.planId} = 'ultra' THEN 'ultra'
          WHEN ${users.planId} = 'pro' OR ${settled.planId} = 'pro' THEN 'pro'
          ELSE 'free'
        END`,
      })
      .where(eq(users.id, settled.userId))
      .returning({ credits: users.credits })
    const balanceAfter = balances[0]?.credits ?? 0
    await tx.insert(creditTransactions).values({
      userId: settled.userId,
      amount: settled.creditsGranted,
      type: 'purchase',
      balanceAfter,
      description: `Purchase ${settled.planId} ${settled.billingPeriod} (${settled.orderId})`,
    })
    return { creditsGranted: settled.creditsGranted, balanceAfter }
  })
}
