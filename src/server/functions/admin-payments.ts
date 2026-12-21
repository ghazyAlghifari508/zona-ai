import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { z } from 'zod'
import { listAdminPaymentsCore } from '../core/admin-payments'

export const adminPaymentsQuerySchema = z.object({
  page: z.number().int().min(1).optional(),
  limit: z.number().int().min(1).max(100).optional(),
  search: z.string().max(120).nullish(),
})

export const listAdminPaymentsFn = createServerFn({ method: 'GET' })
  .validator((data: unknown) => adminPaymentsQuerySchema.parse(data))
  .handler(({ data }) =>
    listAdminPaymentsCore({ request: getRequest() as Request, ...data }),
  )
