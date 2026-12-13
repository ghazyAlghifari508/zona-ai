import { createFileRoute } from '@tanstack/react-router'
import { databaseClient } from '@/lib/db/index'
import { logServerFailure } from '@/lib/utils/server-log'

let checkInFlight: Promise<boolean> | undefined

function checkDatabase(): Promise<boolean> {
  if (checkInFlight) return checkInFlight
  const query = databaseClient`select 1`
  let timeout: ReturnType<typeof setTimeout>
  const deadline = new Promise<boolean>((resolve) => {
    timeout = setTimeout(() => {
      logServerFailure('database.readiness_failed', 'timeout')
      query.cancel()
      resolve(false)
    }, 1500)
  })
  const ready = query.then(
    () => true,
    () => {
      logServerFailure('database.readiness_failed', 'query')
      return false
    },
  )
  checkInFlight = Promise.race([ready, deadline]).finally(() => {
    clearTimeout(timeout)
  })
  void ready.finally(() => {
    checkInFlight = undefined
  })
  return checkInFlight
}

export const Route = createFileRoute('/readyz')({
  server: {
    handlers: {
      GET: async () => {
        const ready = await checkDatabase()
        return Response.json(
          { status: ready ? 'ok' : 'unavailable' },
          {
            status: ready ? 200 : 503,
            headers: { 'Cache-Control': 'no-store' },
          },
        )
      },
    },
  },
})
