import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { responseRatingInputSchema } from '../../lib/chat/response-rating'
import { setResponseRatingCore } from '../core/response-rating'

export const setResponseRatingFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => responseRatingInputSchema.parse(data))
  .handler(async ({ data }) => {
    const request = getRequest()
    return setResponseRatingCore({ request, data })
  })
