/**
 * Administrative Pro grant. Server-only.
 *
 * A grant is a separate entitlement source: it never rewrites `users.plan_id`
 * (the paid package) or assigns a role. A new grant tops up the credit balance
 * to the Pro allocation when needed and is permanent until revoked.
 */
import { and, eq, isNull, sql } from 'drizzle-orm'
import {
  createAuditMetadata,
  sanitizeAuditText,
} from '../../lib/admin/audit-metadata'
import { requireAdminSession } from '../../lib/auth/admin-guard'
import { type DatabaseTransaction, db } from '../../lib/db/index'
import {
  adminEntitlementGrants,
  auditLogs,
  creditTransactions,
  users,
} from '../../lib/db/schema'
import { getPlanById, isPlanId, type PlanId } from '../../lib/pricing/plans'
import { AppError } from '../../lib/utils/errors'
import { resolveAccountEntitlement } from './entitlement'

if (typeof window !== 'undefined') {
  throw new Error('src/server/core/admin-entitlement.ts is server-only')
}

function storedPlanId(value: string | undefined): PlanId {
  return value !== undefined && isPlanId(value) ? value : 'free'
}

/** Only Pro is grantable; Ultra stays a paid entitlement. */
const GRANTABLE_PLAN_ID: PlanId = 'pro'

export interface AdminGrantTarget {
  userId: string
  email: string
}

export interface GrantResult {
  granted: boolean
  /** False when an identical live grant already existed (idempotent replay). */
  changed: boolean
  userId: string
  email: string
  planId: PlanId
  effectivePlanId: PlanId
  grantedAt: Date
}

export interface RevokeResult {
  revoked: boolean
  userId: string
  email: string
  effectivePlanId: PlanId
}

/**
 * Resolves the target from an exact, unique identity. Email is matched
 * case-insensitively but as a whole string; zero or multiple matches abort
 * before any write.
 */
export async function resolveUniqueUserByEmail(
  email: string,
): Promise<AdminGrantTarget> {
  const normalized = email.trim().toLowerCase()
  if (normalized === '') {
    throw new AppError('Email target wajib diisi.', 400, 'ERR-002')
  }
  const rows = await db
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(sql`lower(${users.email}) = ${normalized}`)
    .limit(2)
  if (rows.length === 0) {
    throw new AppError(
      `Tidak ada akun dengan email ${normalized}.`,
      404,
      'ERR-003',
    )
  }
  if (rows.length > 1) {
    throw new AppError(
      `Email ${normalized} cocok dengan lebih dari satu akun. Operasi dibatalkan.`,
      409,
      'ERR-004',
    )
  }
  return { userId: rows[0].id, email: rows[0].email }
}

async function resolveUserById(userId: string): Promise<AdminGrantTarget> {
  const [row] = await db
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
  if (!row) {
    throw new AppError('Pengguna tidak ditemukan.', 404, 'ERR-003')
  }
  return { userId: row.id, email: row.email }
}

async function liveGrantFor(userId: string, tx?: DatabaseTransaction) {
  const [row] = await (tx ?? db)
    .select({
      id: adminEntitlementGrants.id,
      planId: adminEntitlementGrants.planId,
      grantedAt: adminEntitlementGrants.grantedAt,
    })
    .from(adminEntitlementGrants)
    .where(
      and(
        eq(adminEntitlementGrants.userId, userId),
        isNull(adminEntitlementGrants.revokedAt),
      ),
    )
    .limit(1)
  return row ?? null
}

export interface AdminGrantTargetPreview extends AdminGrantTarget {
  hasLiveGrant: boolean
  storedPlanId: PlanId
  effectivePlanId: PlanId
  trialActive: boolean
}

/**
 * Read-only target preview used by the admin UI confirm dialog: resolves the
 * exact identity and reports the current state before any write.
 */
export async function resolveAdminGrantTargetCore(params: {
  request: Request
  targetEmail: string
}): Promise<AdminGrantTargetPreview> {
  await requireAdminSession(params.request)
  const target = await resolveUniqueUserByEmail(params.targetEmail)
  const [grant, effective, stored] = await Promise.all([
    liveGrantFor(target.userId),
    resolveAccountEntitlement(target.userId),
    db
      .select({ planId: users.planId })
      .from(users)
      .where(eq(users.id, target.userId))
      .limit(1),
  ])
  return {
    ...target,
    hasLiveGrant: grant !== null,
    storedPlanId: storedPlanId(stored[0]?.planId),
    effectivePlanId: effective.planId,
    trialActive: effective.trialActive,
  }
}

export async function grantAdminProCore(params: {
  request: Request
  /** Explicit target identity: exact user id, or exact email. */
  targetUserId?: string | null
  targetEmail?: string | null
  reason?: string | null
}): Promise<GrantResult> {
  const session = await requireAdminSession(params.request)
  const target =
    params.targetUserId !== null && params.targetUserId !== undefined
      ? await resolveUserById(params.targetUserId)
      : await resolveUniqueUserByEmail(params.targetEmail ?? '')

  const now = new Date()
  const reason = sanitizeAuditText(params.reason)
  const grant = await db.transaction(async (tx) => {
    const [account] = await tx
      .select({ credits: users.credits })
      .from(users)
      .where(eq(users.id, target.userId))
      .for('no key update')
    if (!account) {
      throw new AppError('Pengguna tidak ditemukan.', 404, 'ERR-003')
    }

    const existing = await liveGrantFor(target.userId, tx)
    if (existing !== null) {
      return {
        changed: false,
        planId: isPlanId(existing.planId) ? existing.planId : GRANTABLE_PLAN_ID,
        grantedAt: existing.grantedAt,
      }
    }

    const [inserted] = await tx
      .insert(adminEntitlementGrants)
      .values({
        userId: target.userId,
        planId: GRANTABLE_PLAN_ID,
        grantedByUserId: session.user.id,
        grantedByEmail: session.user.email,
        reason,
        grantedAt: now,
      })
      .onConflictDoNothing()
      .returning({ grantedAt: adminEntitlementGrants.grantedAt })
    if (!inserted) {
      throw new AppError(
        'Hibah Pro lain sedang aktif untuk akun ini.',
        409,
        'ERR-004',
      )
    }

    const allocation = getPlanById(GRANTABLE_PLAN_ID).credits
    const creditsBefore = account.credits
    const creditsAfter = Math.max(creditsBefore, allocation)
    const creditsGranted = creditsAfter - creditsBefore
    if (creditsGranted > 0) {
      await tx
        .update(users)
        .set({ credits: sql`GREATEST(${users.credits}, ${allocation})` })
        .where(eq(users.id, target.userId))
      await tx.insert(creditTransactions).values({
        userId: target.userId,
        amount: creditsGranted,
        type: 'refill',
        balanceAfter: creditsAfter,
        description: `Hibah Pro admin: alokasi kredit Pro (${allocation})`,
        createdAt: now,
      })
    }

    await tx.insert(auditLogs).values({
      adminId: session.user.id,
      adminEmail: session.user.email,
      action: 'entitlement.grant',
      targetId: target.userId,
      targetType: 'user',
      metadata: createAuditMetadata({
        actor: {
          id: session.user.id,
          displayName: session.user.name ?? session.user.email,
        },
        target: {
          id: target.userId,
          displayName: target.email,
        },
        details: {
          planId: GRANTABLE_PLAN_ID,
          previousStatus: 'free',
          status: 'pro',
          reason,
          permanent: true,
          creditsBefore,
          creditsAfter,
          creditsGranted,
        },
      }),
      createdAt: now,
    })
    return {
      changed: true,
      planId: GRANTABLE_PLAN_ID,
      grantedAt: inserted.grantedAt,
    }
  })

  const effective = await resolveAccountEntitlement(target.userId)
  return {
    granted: true,
    userId: target.userId,
    email: target.email,
    effectivePlanId: effective.planId,
    ...grant,
  }
}

export async function revokeAdminProCore(params: {
  request: Request
  targetUserId?: string | null
  targetEmail?: string | null
  reason?: string | null
}): Promise<RevokeResult> {
  const session = await requireAdminSession(params.request)
  const target =
    params.targetUserId !== null && params.targetUserId !== undefined
      ? await resolveUserById(params.targetUserId)
      : await resolveUniqueUserByEmail(params.targetEmail ?? '')

  const existing = await liveGrantFor(target.userId)
  if (existing === null) {
    const effective = await resolveAccountEntitlement(target.userId)
    return {
      revoked: false,
      userId: target.userId,
      email: target.email,
      effectivePlanId: effective.planId,
    }
  }

  const now = new Date()
  const reason = sanitizeAuditText(params.reason)
  await db.transaction(async (tx) => {
    const revoked = await tx
      .update(adminEntitlementGrants)
      .set({ revokedAt: now, revokedByEmail: session.user.email })
      .where(
        and(
          eq(adminEntitlementGrants.id, existing.id),
          isNull(adminEntitlementGrants.revokedAt),
        ),
      )
      .returning({ id: adminEntitlementGrants.id })
    if (revoked.length === 0) return
    await tx.insert(auditLogs).values({
      adminId: session.user.id,
      adminEmail: session.user.email,
      action: 'entitlement.revoke',
      targetId: target.userId,
      targetType: 'user',
      metadata: createAuditMetadata({
        actor: {
          id: session.user.id,
          displayName: session.user.name ?? session.user.email,
        },
        target: {
          id: target.userId,
          displayName: target.email,
        },
        details: {
          planId: isPlanId(existing.planId)
            ? existing.planId
            : GRANTABLE_PLAN_ID,
          previousStatus: 'pro',
          status: 'free',
          reason,
        },
      }),
      createdAt: now,
    })
  })

  const effective = await resolveAccountEntitlement(target.userId)
  return {
    revoked: true,
    userId: target.userId,
    email: target.email,
    effectivePlanId: effective.planId,
  }
}
