export function logServerFailure(event: string, reason?: string): void {
  console.error(JSON.stringify({ level: 'error', event, reason }))
}
