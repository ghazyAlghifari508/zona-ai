export type FailureCategory =
  | 'provider_failure'
  | 'unsupported_capability'
  | 'invalid_model_output'
  | 'schema_rejection'
  | 'rendering_failure'
  | 'runtime_exception'
  | 'truncated'
  | 'cancelled'

export type FailureDetail = {
  stage?: string
  modelId?: string
  provider?: string
  generationId?: string
  schemaVersion?: number
  correlationId?: string
  category?: FailureCategory
  errorName?: string
  statusCode?: number
}

export function logServerFailure(
  event: string,
  detail?: FailureDetail | string,
): void {
  if (typeof detail === 'string') {
    console.error(JSON.stringify({ level: 'error', event, reason: detail }))
    return
  }
  console.error(JSON.stringify({ level: 'error', event, ...detail }))
}

export function logServerEvent(
  event: string,
  detail?: Record<string, string>,
): void {
  console.info(JSON.stringify({ level: 'info', event, ...detail }))
}
