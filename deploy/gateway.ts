import { readFile, rename, writeFile } from 'node:fs/promises'
import { z } from 'zod'

const base = 'http://127.0.0.1:20129'
const keyPath = '/data/runtime/app/router-key'
const keyName = 'ZonaLLM managed'
const keySchema = z.string().regex(/^[A-Za-z0-9_.-]{10,256}$/)

function request(path: string, init?: RequestInit) {
  return fetch(base + path, {
    ...init,
    redirect: 'manual',
    signal: AbortSignal.timeout(8000),
  })
}

async function provisionKey() {
  const login = await request('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password: process.env.ROUTER_INITIAL_PASSWORD }),
  })
  const cookie = login.headers
    .getSetCookie()
    .find((value) => value.startsWith('auth_token='))
    ?.split(';')[0]
  if (!login.ok || !cookie)
    throw new Error('9Router login failed during gateway key setup')

  const headers = { cookie, 'content-type': 'application/json' }
  const settings = await request('/api/settings', {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ requireLogin: true, requireApiKey: true }),
  })
  if (!settings.ok)
    throw new Error('9Router auth settings could not be applied')

  const listing = await request('/api/keys', { headers })
  if (!listing.ok) throw new Error('9Router could not list service keys')
  const { keys } = z
    .object({
      keys: z.array(
        z.object({ name: z.string(), key: keySchema, isActive: z.boolean() }),
      ),
    })
    .parse(await listing.json())
  const existing = keys.find((key) => key.name === keyName && key.isActive)
  if (existing) return existing.key

  const created = await request('/api/keys', {
    method: 'POST',
    headers,
    body: JSON.stringify({ name: keyName }),
  })
  if (!created.ok) throw new Error('9Router could not create the service key')
  return z.object({ key: keySchema }).parse(await created.json()).key
}

try {
  const mode = await request('/api/settings/require-login')
  if (!mode.ok) throw new Error('9Router dashboard settings unavailable')
  const savedKey = await readFile(keyPath, 'utf8').catch((error: unknown) => {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT')
      return ''
    throw error
  })
  const key = keySchema.parse(
    process.env.NINE_ROUTER_API_KEY ||
      savedKey.trim() ||
      (await provisionKey()),
  )
  if (
    !(await (await request('/api/settings/require-login')).json()).requireLogin
  ) {
    throw new Error('Enable Require Login in the 9Router dashboard')
  }
  const headers = { 'x-real-ip': '127.0.0.1' }
  const anonymous = await request('/v1/models', { headers })
  const authorized = await request('/v1/models', {
    headers: { ...headers, authorization: `Bearer ${key}` },
  })
  if (anonymous.status !== 401)
    throw new Error('9Router accepted an unauthenticated gateway request')
  if (!authorized.ok)
    throw new Error(
      '9Router rejected the service key; provide an active NINE_ROUTER_API_KEY',
    )
  await writeFile(`${keyPath}.tmp`, key, { mode: 0o600 })
  await rename(`${keyPath}.tmp`, keyPath)
} catch (error) {
  const detail =
    error instanceof Error && error.name === 'Error'
      ? error.message
      : 'unexpected gateway response'
  console.error(`Gateway initialization failed: ${detail}`)
  process.exitCode = 1
}
