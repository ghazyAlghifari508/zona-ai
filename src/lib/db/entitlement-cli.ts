/**
 * Local entitlement administration CLI.
 *
 * Production grants run through the authenticated admin UI, which does not
 * depend on shell access. This CLI exists for local verification only.
 *
 *   bun src/lib/db/entitlement-cli.ts grant  <email>
 *   bun src/lib/db/entitlement-cli.ts revoke <email>
 *   bun src/lib/db/entitlement-cli.ts show   <email>
 *
 * The operator identity is the email passed as ENTITLEMENT_CLI_ADMIN_EMAIL, or
 * `ADMIN_EMAILS`' first entry, and it must belong to an existing admin account.
 */
import { eq, sql } from 'drizzle-orm'
import { createAuditMetadata, sanitizeAuditText } from '../admin/audit-metadata'
import { databaseClient, db } from './index'
import { adminEntitlementGrants, auditLogs, users } from './schema'

const [action, rawEmail, ...reasonParts] = process.argv.slice(2)

function fail(message: string): never {
  console.error(message)
  process.exitCode = 1
  throw new Error(message)
}

async function resolveUser(email: string) {
  const normalized = email.trim().toLowerCase()
  if (normalized === '') fail('Usage: <grant|revoke|show> <email> [reason]')
  const rows = await db
    .select({ id: users.id, email: users.email, planId: users.planId })
    .from(users)
    .where(sql`lower(${users.email}) = ${normalized}`)
    .limit(2)
  if (rows.length === 0) fail(`No account with email ${normalized}.`)
  if (rows.length > 1) fail(`Email ${normalized} matches multiple accounts.`)
  return rows[0]
}

async function resolveOperator() {
  const configured =
    process.env.ENTITLEMENT_CLI_ADMIN_EMAIL?.trim() ||
    process.env.ADMIN_EMAILS?.split(',')[0]?.trim() ||
    ''
  if (configured === '') fail('Set ENTITLEMENT_CLI_ADMIN_EMAIL.')
  const [operator] = await db
    .select({ id: users.id, email: users.email, name: users.name })
    .from(users)
    .where(sql`lower(${users.email}) = ${configured.toLowerCase()}`)
    .limit(1)
  if (!operator) fail(`Operator ${configured} does not exist.`)
  if (operator.email === undefined) fail('Operator email unavailable.')
  const [role] = await db
    .select({ role: users.role })
    .from(users)
    .where(eq(users.id, operator.id))
  if (role?.role !== 'admin') fail(`Operator ${configured} is not an admin.`)
  return operator
}

try {
  const target = await resolveUser(rawEmail ?? '')

  if (action === 'show') {
    const [grant] = await db
      .select()
      .from(adminEntitlementGrants)
      .where(
        sql`${adminEntitlementGrants.userId} = ${target.id} AND ${adminEntitlementGrants.revokedAt} IS NULL`,
      )
      .limit(1)
    console.log({
      email: target.email,
      storedPlanId: target.planId,
      adminGrant: grant ?? null,
    })
  } else if (action === 'grant') {
    const operator = await resolveOperator()
    const now = new Date()
    const reason = sanitizeAuditText(reasonParts.join(' ') || null)
    await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(adminEntitlementGrants)
        .values({
          userId: target.id,
          planId: 'pro',
          grantedByUserId: operator.id,
          grantedByEmail: operator.email,
          reason,
          grantedAt: now,
        })
        .onConflictDoNothing()
        .returning({ id: adminEntitlementGrants.id })
      if (inserted.length === 0) {
        console.log(`Live grant already active for ${target.email}; no change.`)
        return
      }
      await tx.insert(auditLogs).values({
        adminId: operator.id,
        adminEmail: operator.email,
        action: 'entitlement.grant',
        targetId: target.id,
        targetType: 'user',
        metadata: createAuditMetadata({
          actor: {
            id: operator.id,
            displayName: operator.name ?? operator.email,
          },
          target: { id: target.id, displayName: target.email },
          details: {
            planId: 'pro',
            previousStatus: 'free',
            status: 'pro',
            reason,
            permanent: true,
            channel: 'cli',
          },
        }),
        createdAt: now,
      })
      console.log(`Granted permanent Pro to ${target.email}.`)
    })
  } else if (action === 'revoke') {
    const operator = await resolveOperator()
    const now = new Date()
    const reason = sanitizeAuditText(reasonParts.join(' ') || null)
    await db.transaction(async (tx) => {
      const revoked = await tx
        .update(adminEntitlementGrants)
        .set({ revokedAt: now, revokedByEmail: operator.email })
        .where(
          sql`${adminEntitlementGrants.userId} = ${target.id} AND ${adminEntitlementGrants.revokedAt} IS NULL`,
        )
        .returning({ id: adminEntitlementGrants.id })
      if (revoked.length === 0) {
        console.log(`No live grant for ${target.email}; no change.`)
        return
      }
      await tx.insert(auditLogs).values({
        adminId: operator.id,
        adminEmail: operator.email,
        action: 'entitlement.revoke',
        targetId: target.id,
        targetType: 'user',
        metadata: createAuditMetadata({
          actor: {
            id: operator.id,
            displayName: operator.name ?? operator.email,
          },
          target: { id: target.id, displayName: target.email },
          details: {
            planId: 'pro',
            previousStatus: 'pro',
            status: 'free',
            reason,
            channel: 'cli',
          },
        }),
        createdAt: now,
      })
      console.log(`Revoked Pro grant for ${target.email}.`)
    })
  } else {
    fail('Usage: <grant|revoke|show> <email> [reason]')
  }
} finally {
  await databaseClient.end()
}
