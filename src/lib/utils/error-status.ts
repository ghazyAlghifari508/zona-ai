import { AppError } from './errors'

export function clientErrorStatus(error: unknown): number | null {
  if (typeof error !== 'object' || error === null || !('status' in error)) {
    return null
  }
  const status = error.status
  if (typeof status !== 'number' || !Number.isInteger(status)) return null
  return status >= 400 && status <= 499 ? status : null
}

export function clientErrorForStatus(status: number): AppError {
  if (status === 404) return new AppError('Not Found', 404, 'ERR-003')
  if (status === 403) return new AppError('Forbidden', 403, 'ERR-003')
  return new AppError('Permintaan tidak dapat diproses.', status, 'ERR-003')
}
