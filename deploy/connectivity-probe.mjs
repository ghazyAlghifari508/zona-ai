#!/usr/bin/env node
// deploy/connectivity-probe.mjs — One-shot Cloudflare Tunnel connectivity diagnostic
// Runs once at container startup. No persistent state. Always exits 0.

const TS = () => new Date().toISOString()
const log = (...args) =>
  process.stderr.write(`[connectivity-probe] ${TS()} ${args.join(' ')}\n`)

const DEADLINE_MS = 12_000
const PER_RESOLVE_TIMEOUT = 5_000
const PER_CONNECT_TIMEOUT = 5_000
const PORT = 7844
const ENDPOINTS = ['region1.v2.argotunnel.com', 'region2.v2.argotunnel.com']

import * as dns from 'node:dns'
import * as net from 'node:net'

const resolveWithTimeout = (fn, host, ms) => {
  let timer
  return Promise.race([
    fn(host),
    new Promise((_, reject) => {
      timer = setTimeout(
        () =>
          reject(
            Object.assign(new Error('Resolution timed out'), {
              code: 'ETIMEDOUT',
            }),
          ),
        ms,
      )
    }),
  ]).finally(() => clearTimeout(timer))
}

const connectWithTimeout = (address, port, ms) => {
  let timer
  return new Promise((resolve, reject) => {
    const socket = new net.Socket()
    let settled = false
    const done = (err) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      socket.destroy()
      if (err) reject(err)
      else resolve()
    }
    timer = setTimeout(
      () =>
        done(
          Object.assign(new Error('Connection timed out'), {
            code: 'ETIMEDOUT',
          }),
        ),
      ms,
    )
    socket.on('connect', () => done())
    socket.on('error', done)
    socket.connect(port, address)
  })
}

async function checkEndpoint(host) {
  const result = {
    host,
    dns: { A: null, AAAA: null },
    tcp: [],
    overall: 'INCONCLUSIVE',
  }

  // Resolve A and AAAA independently with timeouts
  const dnsPromises = [
    resolveWithTimeout(dns.promises.resolve4, host, PER_RESOLVE_TIMEOUT)
      .then((addrs) => {
        result.dns.A = { status: 'OK', addresses: addrs }
        return addrs
      })
      .catch((err) => {
        result.dns.A = { status: 'FAIL', error: err.code || err.message }
        return []
      }),
    resolveWithTimeout(dns.promises.resolve6, host, PER_RESOLVE_TIMEOUT)
      .then((addrs) => {
        result.dns.AAAA = { status: 'OK', addresses: addrs }
        return addrs
      })
      .catch((err) => {
        result.dns.AAAA = { status: 'FAIL', error: err.code || err.message }
        return []
      }),
  ]
  const [v4addrs, v6addrs] = await Promise.all(dnsPromises)

  const allAddresses = [
    ...v4addrs.map((a) => ({ address: a, family: 4 })),
    ...v6addrs.map((a) => ({ address: a, family: 6 })),
  ]
  result.dns.resolved = allAddresses.length > 0

  if (!result.dns.resolved) {
    log(`DNS_FAIL ${host} — no addresses resolved`)
    result.overall = 'FAIL'
    return result
  }

  // Log resolved addresses
  const addrStr = allAddresses
    .map((a) => `[${a.family === 4 ? 'IPv4' : 'IPv6'}]${a.address}`)
    .join(', ')
  log(`DNS_OK ${host}: ${addrStr}`)

  // TCP connect to first IPv4 and first IPv6 (one per family) concurrently
  const familiesSeen = new Set()
  const connectAttempts = allAddresses
    .filter((a) => {
      const key = a.family
      if (familiesSeen.has(key)) return false
      familiesSeen.add(key)
      return true
    })
    .map(async ({ address, family }) => {
      const entry = {
        family,
        address,
        status: null,
        durationMs: null,
        error: null,
      }
      const start = Date.now()
      try {
        await connectWithTimeout(address, PORT, PER_CONNECT_TIMEOUT)
        entry.status = 'PASS'
        entry.durationMs = Date.now() - start
        log(
          `TCP_PASS ${host} [${family === 4 ? 'IPv4' : 'IPv6'}]${address}:${PORT} (${entry.durationMs}ms)`,
        )
      } catch (err) {
        entry.status = 'FAIL'
        entry.error = err.code || err.message
        entry.durationMs = Date.now() - start
        log(
          `TCP_FAIL ${host} [${family === 4 ? 'IPv4' : 'IPv6'}]${address}:${PORT} ${entry.error} (${entry.durationMs}ms)`,
        )
      }
      return entry
    })

  result.tcp = await Promise.all(connectAttempts)

  // Overall: PASS if any TCP succeeded, FAIL if all TCP attempts failed, INCONCLUSIVE if no TCP attempted
  const anyPass = result.tcp.some((t) => t.status === 'PASS')
  if (anyPass) result.overall = 'PASS'
  else if (result.tcp.length > 0) result.overall = 'FAIL'

  log(`ENDPOINT_RESULT ${host}: ${result.overall}`)
  return result
}

async function main() {
  log(
    `DIAGNOSTIC_START endpoints=${ENDPOINTS.join(',')} port=${PORT} deadline=${DEADLINE_MS}ms`,
  )
  const deadline = setTimeout(() => {
    log('GLOBAL_DEADLINE exceeded — forcing exit')
    process.exit(0)
  }, DEADLINE_MS)

  const results = await Promise.all(
    ENDPOINTS.map((h) =>
      checkEndpoint(h).catch((err) => ({
        host: h,
        error: err.message,
        overall: 'ERROR',
      })),
    ),
  )
  log(`DIAGNOSTIC_SUMMARY ${JSON.stringify(results)}`)
  clearTimeout(deadline)
  process.exit(0)
}

main().catch((err) => {
  log(`FATAL ${err?.message || err}`)
  process.exit(0)
})
