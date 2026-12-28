import { describe, expect, it } from 'vitest'
import {
  clientErrorForStatus,
  clientErrorStatus,
} from '../../src/lib/utils/error-status'
import {
  AppError,
  getZonaError,
  throwZonaError,
  ZONA_ERROR_CODES,
} from '../../src/lib/utils/errors'

describe('errors', () => {
  it('ERR-001 maps to 502 retryable', () => {
    const e = getZonaError('ERR-001')
    expect(e.code).toBe('ERR-001')
    expect(e.status).toBe(502)
    expect(e.retryable).toBe(true)
  })

  it('ERR-019 maps to 402 insufficient credits', () => {
    const e = getZonaError('ERR-019')
    expect(e.status).toBe(402)
    expect(e.retryable).toBe(false)
    expect(e.message).toContain('Kredit')
  })

  it('ERR-002 maps to 401 login action', () => {
    const e = getZonaError('ERR-002')
    expect(e.status).toBe(401)
    expect(e.action).toBe('login')
  })

  it('throwZonaError throws with status and code', () => {
    expect(() => throwZonaError('ERR-003')).toThrow(/ERR-003/)
    try {
      throwZonaError('ERR-003')
    } catch (err) {
      const e = err as { status: number; code: string; retryable: boolean }
      expect(e.status).toBe(400)
      expect(e.code).toBe('ERR-003')
      expect(e.retryable).toBe(false)
    }
  })

  it('all 23 codes defined (ERR-001..ERR-023)', () => {
    expect(ZONA_ERROR_CODES).toHaveLength(23)
    for (let i = 1; i <= 23; i++) {
      const code = `ERR-${String(i).padStart(3, '0')}`
      expect(getZonaError(code)).toBeDefined()
      expect(getZonaError(code).code).toBe(code)
    }
  })

  it('ERR-023 maps to conversation limit denial without retry', () => {
    const e = getZonaError('ERR-023')
    expect(e.status).toBe(403)
    expect(e.retryable).toBe(false)
    expect(e.action).toBe('new-chat')
  })

  it('ERR-022 maps to premium access denial with an upgrade action', () => {
    const e = getZonaError('ERR-022')
    expect(e.status).toBe(403)
    expect(e.retryable).toBe(false)
    expect(e.action).toBe('upgrade-plan')
  })

  it('unknown code throws', () => {
    expect(() => getZonaError('ERR-999')).toThrow(/Unknown/)
  })

  it('maps plain errors with a 4xx status to that status and leaves 5xx to the 500 path', () => {
    expect(
      clientErrorStatus(Object.assign(new Error('Not Found'), { status: 404 })),
    ).toBe(404)
    expect(
      clientErrorStatus(Object.assign(new Error('Forbidden'), { status: 403 })),
    ).toBe(403)
    expect(clientErrorStatus(new AppError('Bad', 400, 'ERR-001'))).toBe(400)
    expect(
      clientErrorStatus(Object.assign(new Error('Boom'), { status: 500 })),
    ).toBeNull()
    expect(clientErrorStatus(new Error('Unexpected'))).toBeNull()
    expect(clientErrorStatus({ status: '404' })).toBeNull()
    expect(clientErrorStatus(null)).toBeNull()
  })

  it('builds generic client-facing errors without leaking internals', () => {
    const notFound = clientErrorForStatus(404)
    expect(notFound).toBeInstanceOf(AppError)
    expect(notFound.status).toBe(404)
    expect(notFound.message).toBe('Not Found')
    const forbidden = clientErrorForStatus(403)
    expect(forbidden.status).toBe(403)
    expect(forbidden.message).toBe('Forbidden')
    const other = clientErrorForStatus(422)
    expect(other.status).toBe(422)
    expect(other.message).not.toContain('Error')
  })
})
