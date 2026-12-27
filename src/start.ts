import { isNotFound, isRedirect } from '@tanstack/react-router'
import {
  createCsrfMiddleware,
  createMiddleware,
  createStart,
} from '@tanstack/react-start'
import {
  setResponseHeader,
  setResponseStatus,
} from '@tanstack/react-start/server'
import { ZodError } from 'zod'
import {
  clientErrorForStatus,
  clientErrorStatus,
} from './lib/utils/error-status'
import { AppError, ZonaApiError } from './lib/utils/errors'
import { logServerFailure } from './lib/utils/server-log'

const csrf = createCsrfMiddleware({
  filter: ({ handlerType }) => handlerType === 'serverFn',
})

function publicError<T extends AppError | ZonaApiError>(error: T): T {
  error.stack = undefined
  return error
}

const handleError = createMiddleware({ type: 'function' }).server(
  async ({ next }) => {
    try {
      return await next()
    } catch (error) {
      if (
        process.env.NODE_ENV !== 'production' ||
        error instanceof Response ||
        isRedirect(error) ||
        isNotFound(error)
      )
        throw error
      if (error instanceof ZodError) {
        setResponseStatus(400)
        throw publicError(
          new AppError('Data permintaan tidak valid.', 400, 'ERR-001'),
        )
      }
      if (error instanceof AppError || error instanceof ZonaApiError) {
        setResponseStatus(error.status)
        if (error instanceof ZonaApiError && error.retryAfterSeconds) {
          setResponseHeader('Retry-After', String(error.retryAfterSeconds))
        }
        if (error.status < 500 || error instanceof ZonaApiError)
          throw publicError(error)
      }
      const status = clientErrorStatus(error)
      if (status !== null) {
        setResponseStatus(status)
        throw publicError(clientErrorForStatus(status))
      }
      logServerFailure('http.server_function_failed')
      setResponseStatus(500)
      throw publicError(
        new AppError('Terjadi kendala teknis. Silakan coba lagi.', 500),
      )
    }
  },
)

export const startInstance = createStart(() => ({
  requestMiddleware: [csrf],
  functionMiddleware: [handleError],
}))
