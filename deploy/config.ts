import '../src/lib/env.server'

function requireValue(condition: unknown, field: string): asserts condition {
  if (!condition) throw new Error(`Invalid deployment setting: ${field}`)
}

const values = process.env
const appHost = new URL(values.APP_URL ?? '').hostname
const routerHost = values.ROUTER_HOSTNAME ?? ''
const hostname =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/
requireValue(
  hostname.test(appHost) && !new URL(values.APP_URL ?? '').port,
  'APP_URL',
)
requireValue(
  hostname.test(routerHost) && appHost !== routerHost,
  'ROUTER_HOSTNAME',
)

const secrets = [
  'ROUTER_INITIAL_PASSWORD',
  'ROUTER_EDGE_PASSWORD',
  'ROUTER_SECRET',
] as const
for (const field of secrets) {
  const value = values[field] ?? ''
  requireValue(
    /^[a-f0-9]{40,64}$/.test(value) && new Set(value).size >= 12,
    field,
  )
}
requireValue(
  new Set(secrets.map((field) => values[field])).size === secrets.length,
  'distinct router secrets',
)
requireValue(/^[a-f0-9]{32}$/.test(values.R2_ACCOUNT_ID ?? ''), 'R2_ACCOUNT_ID')

if (values.BACKUP_ENABLED !== 'false') {
  const bucket = values.BACKUP_R2_BUCKET ?? ''
  requireValue(
    /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket) &&
      bucket !== values.R2_BUCKET_NAME,
    'BACKUP_R2_BUCKET',
  )
  requireValue(
    values.BACKUP_R2_ACCESS_KEY_ID &&
      values.BACKUP_R2_ACCESS_KEY_ID !== values.R2_ACCESS_KEY_ID,
    'BACKUP_R2_ACCESS_KEY_ID',
  )
  requireValue(
    values.BACKUP_R2_SECRET_ACCESS_KEY &&
      values.BACKUP_R2_SECRET_ACCESS_KEY !== values.R2_SECRET_ACCESS_KEY,
    'BACKUP_R2_SECRET_ACCESS_KEY',
  )
  requireValue(
    /^(?:[1-9]|[12][0-9]|30)$/.test(values.BACKUP_RETENTION ?? '7'),
    'BACKUP_RETENTION',
  )
}
requireValue(
  [undefined, 'true', 'false'].includes(values.BACKUP_ENABLED),
  'BACKUP_ENABLED',
)
console.log(appHost)
