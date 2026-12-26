/**
 * Automatic Pro trial initialization. Server-only.
 * Called exactly once per newly created account; every write is guarded so
 * repeated or concurrent calls cannot duplicate the entitlement or its credits.
 */
import { eq, sql } from 'drizzle-orm'
import { db } from '../../lib/db/index'
import {
  creditTransactions,
  trialEntitlements,
  users,
} from '../../lib/db/schema'
import { authoritativeNow } from '../../lib/pricing/clock'
import {
  trialExpiresAtFrom,
  trialPlanId,
} from '../../lib/pricing/effective-plan'
import { TRIAL_CREDITS } from '../../lib/pricing/plans'
import { logServerFailure } from '../../lib/utils/server-log'

if (typeof window !== 'undefined') {
  throw new Error('src/server/core/trial.ts is server-only')
}

export interface TrialInitialization {
  created: boolean
  startedAt: Date | null
  expiresAt: Date | null
  creditsGranted: number
}

const NOT_CREATED: TrialInitialization = {
  created: false,
  startedAt: null,
  expiresAt: null,
  creditsGranted: 0,
}

/**
 * Starts the trial for a freshly created account.
 *
 * The `trial_entitlements` primary key is the idempotency lock: only the
 * transaction whose insert actually created the row grants credits, so a
 * repeated OAuth callback, a session refresh, or two concurrent registrations
 * can never produce a second trial or a second credit grant. Credits and the
 * entitlement row commit together.
 */
export async function initializeTrialForNewAccount(
  userId: string,
  now: Date = authoritativeNow(),
): Promise<TrialInitialization> {
  const expiresAt = trialExpiresAtFrom(now)
  return db.transaction(async (tx) => {
    const inserted = await tx
      .insert(trialEntitlements)
      .values({
        userId,
        planId: trialPlanId(),
        startedAt: now,
        expiresAt,
        creditsGranted: TRIAL_CREDITS,
      })
      .onConflictDoNothing({ target: trialEntitlements.userId })
      .returning({ userId: trialEntitlements.userId })

    if (inserted.length === 0) return NOT_CREATED

    const granted = await tx
      .update(users)
      .set({
        credits: sql`${users.credits} + ${TRIAL_CREDITS}`,
        trialCredits: sql`${users.trialCredits} + ${TRIAL_CREDITS}`,
      })
      .where(eq(users.id, userId))
      .returning({ credits: users.credits })

    const balanceAfter = granted[0]?.credits
    if (balanceAfter === undefined) {
      // The user row vanished mid-registration: roll the entitlement back.
      throw new Error('trial_user_missing')
    }

    await tx.insert(creditTransactions).values({
      userId,
      amount: TRIAL_CREDITS,
      type: 'trial_grant',
      balanceAfter,
      description: 'Pro trial credits',
      createdAt: now,
    })

    return {
      created: true,
      startedAt: now,
      expiresAt,
      creditsGranted: TRIAL_CREDITS,
    }
  })
}

/** Registration-time hook wrapper: a trial failure must never block sign-up. */
export async function initializeTrialAfterAccountCreation(
  userId: string,
): Promise<void> {
  try {
    await initializeTrialForNewAccount(userId)
  } catch {
    logServerFailure('trial.initialize_failed')
  }
}
