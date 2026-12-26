/**
 * @vitest-environment node
 */
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { deductCredits, refundCredits } from '../../src/lib/ai/credits'
import { auth } from '../../src/lib/auth/auth'
import { db } from '../../src/lib/db/index'
import {
  adminEntitlementGrants,
  auditLogs,
  conversations,
  creditTransactions,
  generationRuns,
  messages,
  trialEntitlements,
  users,
} from '../../src/lib/db/schema'
import { setEntitlementClock } from '../../src/lib/pricing/clock'
import {
  TRIAL_CREDITS,
  TRIAL_DURATION_HOURS,
} from '../../src/lib/pricing/plans'
import {
  grantAdminProCore,
  revokeAdminProCore,
} from '../../src/server/core/admin-entitlement'
import {
  getAccountPlanAndCredits,
  resolveAccountEntitlement,
} from '../../src/server/core/entitlement'
import {
  initializeTrialAfterAccountCreation,
  initializeTrialForNewAccount,
} from '../../src/server/core/trial'

const USER_ID = 'trial-lifecycle-user'
const ADMIN_ID = 'trial-lifecycle-admin'
const EMAIL = 'trial-lifecycle@test.com'

function at(iso: string) {
  setEntitlementClock(() => new Date(iso))
}

async function insertUser(overrides: Partial<typeof users.$inferInsert> = {}) {
  await db.insert(users).values({
    id: USER_ID,
    email: EMAIL,
    name: 'Trial User',
    credits: 100,
    planId: 'free',
    role: 'user',
    ...overrides,
  })
}

async function createGenerationRun(genId: string) {
  const [conv] = await db
    .insert(conversations)
    .values({ userId: USER_ID, title: 'trial fixture' })
    .returning()
  const [message] = await db
    .insert(messages)
    .values({ conversationId: conv.id, role: 'assistant', content: '' })
    .returning()
  await db.insert(generationRuns).values({
    id: genId,
    messageId: message.id,
    conversationId: conv.id,
    modelId: 'fixture/premium',
    routerModelId: 'fixture/premium',
    skillId: 'none',
    status: 'streaming',
  })
}

async function readUser() {
  const [row] = await db
    .select({
      credits: users.credits,
      trialCredits: users.trialCredits,
      planId: users.planId,
      role: users.role,
    })
    .from(users)
    .where(eq(users.id, USER_ID))
  return row
}

async function trialRows() {
  return db
    .select()
    .from(trialEntitlements)
    .where(eq(trialEntitlements.userId, USER_ID))
}

async function adminRequest() {
  vi.spyOn(auth.api, 'getSession').mockResolvedValueOnce({
    session: {
      id: 's-admin',
      createdAt: new Date(),
      updatedAt: new Date(),
      userId: ADMIN_ID,
      expiresAt: new Date(Date.now() + 86_400_000),
      token: 'tok-admin',
    },
    user: {
      id: ADMIN_ID,
      email: 'admin-trial@test.com',
      name: 'Admin Trial',
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
      role: 'admin',
      banned: false,
      image: null,
    },
  } as never)
  return new Request('http://localhost:3000/admin')
}

beforeEach(async () => {
  await db.delete(auditLogs).where(eq(auditLogs.targetId, USER_ID))
  await db.delete(users).where(eq(users.id, USER_ID))
  await db.delete(users).where(eq(users.id, ADMIN_ID))
  await db.insert(users).values({
    id: ADMIN_ID,
    email: 'admin-trial@test.com',
    name: 'Admin Trial',
    credits: 100,
    role: 'admin',
  })
  await insertUser()
  vi.restoreAllMocks()
  setEntitlementClock(null)
})

afterEach(async () => {
  setEntitlementClock(null)
  vi.restoreAllMocks()
  await db.delete(auditLogs).where(eq(auditLogs.targetId, USER_ID))
  await db.delete(users).where(eq(users.id, USER_ID))
  await db.delete(users).where(eq(users.id, ADMIN_ID))
})

describe('trial activation', () => {
  it('grants the trial and its credits exactly once', async () => {
    at('2026-01-01T00:00:00.000Z')
    const first = await initializeTrialForNewAccount(USER_ID)
    expect(first.created).toBe(true)
    expect(first.creditsGranted).toBe(TRIAL_CREDITS)
    expect(first.expiresAt?.toISOString()).toBe('2026-01-08T00:00:00.000Z')

    const user = await readUser()
    expect(user?.credits).toBe(100 + TRIAL_CREDITS)
    expect(user?.trialCredits).toBe(TRIAL_CREDITS)

    const txs = await db
      .select()
      .from(creditTransactions)
      .where(eq(creditTransactions.userId, USER_ID))
    expect(txs).toHaveLength(1)
    expect(txs[0]).toMatchObject({ amount: TRIAL_CREDITS, type: 'trial_grant' })

    const second = await initializeTrialForNewAccount(USER_ID)
    expect(second.created).toBe(false)
    expect(await trialRows()).toHaveLength(1)
    expect((await readUser())?.credits).toBe(100 + TRIAL_CREDITS)
  })

  it('survives concurrent registration callbacks without duplicate credits', async () => {
    at('2026-01-01T00:00:00.000Z')
    const results = await Promise.all([
      initializeTrialForNewAccount(USER_ID),
      initializeTrialForNewAccount(USER_ID),
      initializeTrialForNewAccount(USER_ID),
    ])
    expect(results.filter((r) => r.created)).toHaveLength(1)
    expect(await trialRows()).toHaveLength(1)
    expect((await readUser())?.credits).toBe(100 + TRIAL_CREDITS)
    const txs = await db
      .select()
      .from(creditTransactions)
      .where(eq(creditTransactions.userId, USER_ID))
    expect(txs).toHaveLength(1)
  })

  it('never throws into the registration path', async () => {
    await expect(
      initializeTrialAfterAccountCreation('missing-user-id'),
    ).resolves.toBeUndefined()
  })

  it('does not restart the trial on later account reads', async () => {
    at('2026-01-01T00:00:00.000Z')
    await initializeTrialForNewAccount(USER_ID)
    const before = await trialRows()
    await resolveAccountEntitlement(USER_ID)
    await resolveAccountEntitlement(USER_ID)
    const after = await trialRows()
    expect(after[0]?.startedAt.toISOString()).toBe(
      before[0]?.startedAt.toISOString(),
    )
  })
})

describe('trial access and expiry', () => {
  beforeEach(async () => {
    at('2026-01-01T00:00:00.000Z')
    await initializeTrialForNewAccount(USER_ID)
  })

  it('grants Pro premium access while the trial is active', async () => {
    at('2026-01-04T00:00:00.000Z')
    const account = await resolveAccountEntitlement(USER_ID)
    expect(account.planId).toBe('pro')
    expect(account.source).toBe('trial')
    expect(account.trialActive).toBe(true)
    expect(account.trialExpiresAt?.toISOString()).toBe(
      '2026-01-08T00:00:00.000Z',
    )
    expect(account.credits).toBe(100 + TRIAL_CREDITS)
  })

  it('returns to Free at the exact expiry instant and locks remaining trial credits', async () => {
    at('2026-01-08T00:00:00.000Z')
    const account = await resolveAccountEntitlement(USER_ID)
    expect(account.planId).toBe('free')
    expect(account.source).toBe('free')
    expect(account.trialActive).toBe(false)
    expect(account.trialExpired).toBe(true)
    expect(account.trialCredits).toBe(0)
    expect(account.credits).toBe(100)
    const pair = await getAccountPlanAndCredits(USER_ID)
    expect(pair).toEqual({ planId: 'free', credits: 100 })
  })

  it('spends trial credits first so permanent credits survive expiry', async () => {
    at('2026-01-02T00:00:00.000Z')
    const genId = '00000000-0000-4000-8000-000000000501'
    await createGenerationRun(genId)
    await deductCredits({
      userId: USER_ID,
      generationRunId: genId,
      modelId: 'fixture/premium',
      amount: 250,
    })
    let user = await readUser()
    expect(user?.credits).toBe(150)
    expect(user?.trialCredits).toBe(50)

    at('2026-01-09T00:00:00.000Z')
    const account = await resolveAccountEntitlement(USER_ID)
    expect(account.credits).toBe(100)
    expect(account.planId).toBe('free')
    user = await readUser()
    expect(user?.credits).toBe(150)
  })

  it('drops stored trial credits on the next deduction after expiry', async () => {
    at('2026-01-09T00:00:00.000Z')
    await createGenerationRun('00000000-0000-4000-8000-000000000502')
    await deductCredits({
      userId: USER_ID,
      generationRunId: '00000000-0000-4000-8000-000000000502',
      modelId: 'fixture/free',
      amount: 10,
    })
    const user = await readUser()
    expect(user?.credits).toBe(90)
    expect(user?.trialCredits).toBe(0)
  })

  it('rejects a charge larger than the permanent balance once the trial expired', async () => {
    at('2026-01-09T00:00:00.000Z')
    await createGenerationRun('00000000-0000-4000-8000-000000000503')
    await expect(
      deductCredits({
        userId: USER_ID,
        generationRunId: '00000000-0000-4000-8000-000000000503',
        modelId: 'fixture/premium',
        amount: 200,
      }),
    ).rejects.toMatchObject({ status: 402, code: 'ERR-019' })
    const user = await readUser()
    expect(user?.credits).toBe(100 + TRIAL_CREDITS)
  })

  it('refunds within the trial window back to trial credits', async () => {
    at('2026-01-02T00:00:00.000Z')
    const genId = '00000000-0000-4000-8000-000000000504'
    await createGenerationRun(genId)
    await deductCredits({
      userId: USER_ID,
      generationRunId: genId,
      modelId: 'fixture/premium',
      amount: 40,
    })
    await refundCredits({
      userId: USER_ID,
      generationRunId: genId,
      modelId: 'fixture/premium',
      amount: 40,
    })
    const user = await readUser()
    expect(user?.credits).toBe(100 + TRIAL_CREDITS)
    expect(user?.trialCredits).toBe(TRIAL_CREDITS)
  })

  it('never converts a post-expiry refund into spendable credits', async () => {
    at('2026-01-02T00:00:00.000Z')
    const genId = '00000000-0000-4000-8000-000000000505'
    await createGenerationRun(genId)
    await deductCredits({
      userId: USER_ID,
      generationRunId: genId,
      modelId: 'fixture/premium',
      amount: 40,
    })
    at('2026-01-09T00:00:00.000Z')
    await refundCredits({
      userId: USER_ID,
      generationRunId: genId,
      modelId: 'fixture/premium',
      amount: 40,
    })
    const account = await resolveAccountEntitlement(USER_ID)
    expect(account.credits).toBe(100)
    expect(account.planId).toBe('free')
  })

  it('keeps paid and admin entitlements untouched by trial expiry', async () => {
    await db.update(users).set({ planId: 'pro' }).where(eq(users.id, USER_ID))
    at('2026-01-20T00:00:00.000Z')
    const account = await resolveAccountEntitlement(USER_ID)
    expect(account.planId).toBe('pro')
    expect(account.source).toBe('paid')
  })
})

describe('administrative Pro grant', () => {
  it('grants Pro by exact unique email, idempotently, without touching credits or role', async () => {
    const request = await adminRequest()
    const first = await grantAdminProCore({
      request,
      targetEmail: '  TRIAL-LIFECYCLE@test.com ',
      reason: 'Owner decision',
    })
    expect(first).toMatchObject({
      granted: true,
      changed: true,
      userId: USER_ID,
      email: EMAIL,
      planId: 'pro',
      effectivePlanId: 'pro',
    })
    const user = await readUser()
    expect(user?.credits).toBe(100)
    expect(user?.role).toBe('user')
    expect(user?.planId).toBe('free')

    const replay = await grantAdminProCore({
      request: await adminRequest(),
      targetEmail: EMAIL,
    })
    expect(replay.changed).toBe(false)
    expect(replay.effectivePlanId).toBe('pro')
    const live = await db
      .select()
      .from(adminEntitlementGrants)
      .where(eq(adminEntitlementGrants.userId, USER_ID))
    expect(live).toHaveLength(1)
    expect(live[0]?.planId).toBe('pro')
    expect((await readUser())?.credits).toBe(100)

    const audits = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.targetId, USER_ID))
    expect(audits.filter((a) => a.action === 'entitlement.grant')).toHaveLength(
      1,
    )
  })

  it('survives trial expiry and keeps premium access permanently', async () => {
    at('2026-01-01T00:00:00.000Z')
    await initializeTrialForNewAccount(USER_ID)
    await grantAdminProCore({
      request: await adminRequest(),
      targetEmail: EMAIL,
    })
    at('2027-06-01T00:00:00.000Z')
    const account = await resolveAccountEntitlement(USER_ID)
    expect(account.planId).toBe('pro')
    expect(account.source).toBe('admin')
    expect(account.adminGranted).toBe(true)
    expect(account.trialExpired).toBe(true)
    expect(account.trialActive).toBe(false)
  })

  it('does not turn a granted account into a trial account', async () => {
    await grantAdminProCore({
      request: await adminRequest(),
      targetEmail: EMAIL,
    })
    expect(await trialRows()).toHaveLength(0)
    const account = await resolveAccountEntitlement(USER_ID)
    expect(account.trialActive).toBe(false)
    expect(account.trialExpired).toBe(false)
    expect(account.adminGranted).toBe(true)
  })

  it('rejects unknown and ambiguous targets without writing', async () => {
    const request = await adminRequest()
    await expect(
      grantAdminProCore({ request, targetEmail: 'nobody@test.com' }),
    ).rejects.toMatchObject({ status: 404 })
    const [count] = await db
      .select()
      .from(adminEntitlementGrants)
      .where(eq(adminEntitlementGrants.userId, USER_ID))
    expect(count).toBeUndefined()
  })

  it('requires an admin session', async () => {
    vi.spyOn(auth.api, 'getSession').mockResolvedValueOnce({
      session: {
        id: 's-user',
        createdAt: new Date(),
        updatedAt: new Date(),
        userId: USER_ID,
        expiresAt: new Date(Date.now() + 86_400_000),
        token: 'tok-user',
      },
      user: {
        id: USER_ID,
        email: EMAIL,
        name: 'Trial User',
        emailVerified: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        role: 'user',
        banned: false,
        image: null,
      },
    } as never)
    const request = new Request('http://localhost:3000/admin')
    await expect(
      grantAdminProCore({ request, targetEmail: EMAIL }),
    ).rejects.toMatchObject({ status: 403 })
  })

  it('revokes safely and returns the account to its own entitlement', async () => {
    await grantAdminProCore({
      request: await adminRequest(),
      targetEmail: EMAIL,
    })
    const revoked = await revokeAdminProCore({
      request: await adminRequest(),
      targetUserId: USER_ID,
      reason: 'Ended',
    })
    expect(revoked).toMatchObject({
      revoked: true,
      userId: USER_ID,
      effectivePlanId: 'free',
    })
    const account = await resolveAccountEntitlement(USER_ID)
    expect(account.planId).toBe('free')
    expect(account.adminGranted).toBe(false)

    const replay = await revokeAdminProCore({
      request: await adminRequest(),
      targetUserId: USER_ID,
    })
    expect(replay.revoked).toBe(false)
  })
})

describe('existing accounts', () => {
  it('are not retroactively given a trial by account-state reads', async () => {
    const account = await resolveAccountEntitlement(USER_ID)
    expect(account.planId).toBe('free')
    expect(account.trialActive).toBe(false)
    expect(account.trialExpired).toBe(false)
    expect(await trialRows()).toHaveLength(0)
    expect((await readUser())?.credits).toBe(100)
  })

  it('keeps the trial duration constant in hours', () => {
    expect(TRIAL_DURATION_HOURS * 60 * 60 * 1000).toBe(604_800_000)
  })
})
