import { inArray, sql } from 'drizzle-orm'
import { type DatabaseTransaction, db } from '../db/index'
import { creditTransactions } from '../db/schema'
import { authoritativeNow } from '../pricing/clock'
import type { PricingPlan } from '../pricing/plans'
import { AppError } from '../utils/errors'

if (typeof window !== 'undefined') {
  throw new Error(
    'src/lib/ai/credits.ts is server-only — do not import on the client',
  )
}

function getRows<T>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[]
  return (result as { rows: T[] }).rows
}

function assertCreditAmount(amount: number): void {
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new AppError('Invalid credit amount', 400, 'ERR-018')
  }
}

/**
 * Credit consumption order: trial credits are spent first so permanent credits
 * (registration, purchases, admin adjustments) survive the trial. When the
 * trial has ended, any trial credits still stored are dropped in the same
 * statement, so an expired grant can never be spent. The guard on spendable
 * credits keeps the update atomic and the balance non-negative.
 */
function spendCreditsSql(userId: string, amount: number, now: Date) {
  return sql`UPDATE users u SET
    trial_credits = CASE
      WHEN EXISTS (
        SELECT 1 FROM trial_entitlements te
        WHERE te.user_id = u.id AND te.expires_at > ${now.toISOString()}::timestamptz
      ) THEN u.trial_credits - LEAST(u.trial_credits, ${amount})
      ELSE 0
    END,
    credits = u.credits - ${amount} - CASE
      WHEN EXISTS (
        SELECT 1 FROM trial_entitlements te
        WHERE te.user_id = u.id AND te.expires_at > ${now.toISOString()}::timestamptz
      ) THEN 0
      ELSE u.trial_credits
    END
  WHERE u.id = ${userId}
    AND (
      u.credits - CASE
        WHEN EXISTS (
          SELECT 1 FROM trial_entitlements te
          WHERE te.user_id = u.id AND te.expires_at > ${now.toISOString()}::timestamptz
        ) THEN 0
        ELSE u.trial_credits
      END
    ) >= ${amount}
  RETURNING u.credits`
}

/**
 * Refunds restore the trial portion first, capped at the granted trial amount.
 * An expired trial can never convert temporary credits into permanent ones:
 * restored trial credits stay locked by the resolver and are dropped on the
 * next expiry pass.
 */
function refundCreditsSql(userId: string, amount: number) {
  return sql`UPDATE users u SET
    credits = u.credits + ${amount},
    trial_credits = u.trial_credits + LEAST(
      ${amount},
      GREATEST(
        0,
        COALESCE((
          SELECT te.credits_granted FROM trial_entitlements te
          WHERE te.user_id = u.id
        ), 0) - u.trial_credits
      )
    )
  WHERE u.id = ${userId} RETURNING u.credits`
}
export async function deductCredits({
  userId,
  generationRunId,
  modelId,
  amount,
  tx,
}: {
  userId: string
  generationRunId: string
  modelId: string
  amount: number
  tx?: DatabaseTransaction
}): Promise<number> {
  assertCreditAmount(amount)
  const run = async (executor: DatabaseTransaction) => {
    const existing = await executor
      .select({ balanceAfter: creditTransactions.balanceAfter })
      .from(creditTransactions)
      .where(
        sql`${creditTransactions.userId} = ${userId} AND ${creditTransactions.generationRunId} = ${generationRunId} AND ${creditTransactions.type} = 'usage'`,
      )
      .limit(1)
    if (existing[0]) return existing[0].balanceAfter
    const res = await executor.execute(
      spendCreditsSql(userId, amount, authoritativeNow()),
    )
    const rows = getRows<{ credits: number }>(res)
    if (rows.length === 0) {
      const e = new Error('INSUFFICIENT_CREDITS') as Error & {
        status: number
        code: string
      }
      e.status = 402
      e.code = 'ERR-019'
      throw e
    }
    const balanceAfter = rows[0].credits
    await executor.insert(creditTransactions).values({
      userId,
      generationRunId,
      amount: -amount,
      type: 'usage',
      modelId,
      balanceAfter,
      description: `Prompt via ${modelId}`,
    })
    return balanceAfter
  }
  return tx ? run(tx) : db.transaction(run)
}

export async function refundCredits(opts: {
  userId: string
  generationRunId: string
  modelId: string
  amount: number
}): Promise<number> {
  assertCreditAmount(opts.amount)
  return db.transaction(async (tx) => {
    const existing = await tx
      .select({ balanceAfter: creditTransactions.balanceAfter })
      .from(creditTransactions)
      .where(
        sql`${creditTransactions.userId} = ${opts.userId} AND ${creditTransactions.generationRunId} = ${opts.generationRunId} AND ${creditTransactions.type} = 'refund'`,
      )
      .limit(1)
    if (existing[0]) return existing[0].balanceAfter
    const res = await tx.execute(refundCreditsSql(opts.userId, opts.amount))
    const rows = getRows<{ credits: number }>(res)
    const bal = rows[0]?.credits
    if (bal === undefined) {
      throw new AppError('Pengguna tidak ditemukan', 404, 'ERR-003')
    }
    await tx.insert(creditTransactions).values({
      userId: opts.userId,
      generationRunId: opts.generationRunId,
      amount: opts.amount,
      type: 'refund',
      modelId: opts.modelId,
      balanceAfter: bal,
      description: `Refund ${opts.modelId}`,
    })
    return bal
  })
}

export async function deductCompareCredits({
  userId,
  generationRunIds,
  modelIds,
  costs,
  tx,
}: {
  userId: string
  generationRunIds: string[]
  modelIds: string[]
  costs: number[]
  tx?: DatabaseTransaction
}): Promise<number> {
  if (
    generationRunIds.length === 0 ||
    generationRunIds.length !== modelIds.length ||
    modelIds.length !== costs.length
  ) {
    throw new AppError('Invalid comparison charge', 400, 'ERR-018')
  }
  costs.forEach(assertCreditAmount)
  const total = costs.reduce((a, b) => a + b, 0)
  const run = async (executor: DatabaseTransaction) => {
    const existing = await executor
      .select({ balanceAfter: creditTransactions.balanceAfter })
      .from(creditTransactions)
      .where(
        sql`${creditTransactions.userId} = ${userId} AND ${inArray(creditTransactions.generationRunId, generationRunIds)} AND ${creditTransactions.type} = 'usage'`,
      )
    if (existing.length === generationRunIds.length) {
      return existing[existing.length - 1].balanceAfter
    }
    if (existing.length > 0) {
      throw new AppError(
        'Comparison charge already partially recorded',
        409,
        'ERR-020',
      )
    }
    const res = await executor.execute(
      spendCreditsSql(userId, total, authoritativeNow()),
    )
    const rows = getRows<{ credits: number }>(res)
    if (rows.length === 0) {
      const e = new Error('Kredit tidak mencukupi') as Error & {
        status: number
        code: string
      }
      e.status = 402
      e.code = 'ERR-019'
      throw e
    }
    const balanceAfter = rows[0].credits
    for (let i = 0; i < modelIds.length; i++) {
      await executor.insert(creditTransactions).values({
        userId,
        generationRunId: generationRunIds[i],
        amount: -costs[i],
        type: 'usage',
        modelId: modelIds[i],
        balanceAfter,
        description: `Compare via ${modelIds[i]}`,
      })
    }
    return balanceAfter
  }
  return tx ? run(tx) : db.transaction(run)
}

export async function reserveGenerationBatchCredits(
  tx: DatabaseTransaction,
  args: {
    userId: string
    reservations: Array<{
      generationRunId: string
      modelId: string
      amount: number
    }>
  },
): Promise<number> {
  if (args.reservations.length === 0) {
    throw new AppError('Invalid credit reservation', 400, 'ERR-018')
  }
  for (const reservation of args.reservations) {
    assertCreditAmount(reservation.amount)
  }
  const total = args.reservations.reduce((sum, r) => sum + r.amount, 0)
  if (!Number.isSafeInteger(total) || total <= 0) {
    throw new AppError(
      'Total biaya kredit harus bilangan bulat positif',
      400,
      'ERR-018',
    )
  }
  const res = await tx.execute(
    spendCreditsSql(args.userId, total, authoritativeNow()),
  )
  const rows = getRows<{ credits: number }>(res)
  if (rows.length === 0) {
    throw new AppError('Kredit tidak mencukupi', 402, 'ERR-019')
  }
  const balanceAfter = rows[0].credits
  for (const reservation of args.reservations) {
    await tx.insert(creditTransactions).values({
      userId: args.userId,
      generationRunId: reservation.generationRunId,
      amount: -reservation.amount,
      type: 'usage',
      modelId: reservation.modelId,
      balanceAfter,
      description: `Prompt via ${reservation.modelId}`,
    })
  }
  return balanceAfter
}

export async function getCreditBalance(userId: string): Promise<number> {
  const res = await db.execute(
    sql`SELECT credits FROM users WHERE id=${userId}`,
  )
  const rows = getRows<{ credits: number }>(res)
  return rows[0]?.credits ?? 0
}

export async function resetDevCredits(
  tx: DatabaseTransaction,
  {
    userId,
    plan,
    lockedBalance,
  }: { userId: string; plan: PricingPlan; lockedBalance: number },
): Promise<number> {
  const allocation = plan.credits
  const res = await tx.execute(
    sql`UPDATE users SET credits=${allocation}, trial_credits=LEAST(trial_credits, ${allocation}) WHERE id=${userId} RETURNING credits`,
  )
  const [row] = getRows<{ credits: number }>(res)
  const balance = row.credits
  const delta = balance - lockedBalance

  if (delta !== 0) {
    await tx.insert(creditTransactions).values({
      userId,
      amount: delta,
      type: delta > 0 ? 'refill' : 'adjustment',
      balanceAfter: balance,
      description: `Admin reset ke alokasi ${plan.name} (${allocation})`,
    })
  }
  return balance
}
