/**
 * Client-safe server function RPC wrappers for entitlement administration.
 * Core implementations live in src/server/core/ (server-only).
 */
import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { z } from 'zod'
import {
  grantAdminProCore,
  resolveAdminGrantTargetCore,
  revokeAdminProCore,
} from '../core/admin-entitlement'

const targetSchema = z
  .object({
    targetUserId: z.string().min(1).optional().nullable(),
    targetEmail: z.string().min(1).optional().nullable(),
    reason: z.string().max(240).optional().nullable(),
  })
  .refine(
    (value) =>
      Boolean(value.targetUserId?.trim()) || Boolean(value.targetEmail?.trim()),
    { message: 'Sertakan targetUserId atau targetEmail.' },
  )

export const grantAdminProSchema = targetSchema
export const revokeAdminProSchema = targetSchema

export const resolveAdminGrantTargetFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) =>
    z.object({ targetEmail: z.string().min(1) }).parse(data),
  )
  .handler(async ({ data }) => {
    const request = getRequest()
    return resolveAdminGrantTargetCore({
      request,
      targetEmail: data.targetEmail,
    })
  })

export const grantAdminProFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => grantAdminProSchema.parse(data))
  .handler(async ({ data }) => {
    const request = getRequest()
    return grantAdminProCore({
      request,
      targetUserId: data.targetUserId,
      targetEmail: data.targetEmail,
      reason: data.reason,
    })
  })

export const revokeAdminProFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => revokeAdminProSchema.parse(data))
  .handler(async ({ data }) => {
    const request = getRequest()
    return revokeAdminProCore({
      request,
      targetUserId: data.targetUserId,
      targetEmail: data.targetEmail,
      reason: data.reason,
    })
  })
