import { createHash } from 'node:crypto'
import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  rmdirSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { z } from 'zod'
import { evaluateGatewayJob } from '../../lib/ai/p3-gateway.server'
import { discoverGatewayModels } from '../../lib/models/model-probe'
import {
  identityConsistent,
  type P1Capability,
  p1CapabilitySchema,
  probeCapabilities,
} from '../../lib/models/p1-capabilities'
import {
  evidenceRef,
  p1DefaultRoutes,
  p1ReportSchema,
  routeMetadata,
  toRouteResult,
} from '../../lib/models/p1-evidence'
import {
  type P1Task,
  type P1TaskResult,
  p1DefaultSeed,
  p1SuiteVersion,
  p1Tasks,
  rankModels,
  scoreTask,
  summarizeModel,
} from '../../lib/models/p1-suite'
import type { Job } from '../../lib/models/p3-runner'
import { neutralSystem } from '../../lib/models/p3-suite'

const numeric = (fallback: number, min: number, max: number) =>
  z.coerce.number().int().min(min).max(max).default(fallback)

const rowSchema = z
  .object({
    key: z.string(),
    at: z.iso.datetime(),
    route: z.string(),
    taskId: z.string(),
    state: z.string(),
    reservation: z.number().int().positive(),
    points: z.number().min(0).max(1).nullable(),
    retryMs: z.number().nonnegative(),
    latencyMs: z.number().int().nonnegative(),
    identity: z.string().nullable(),
    finish: z.string().nullable(),
    usage: z
      .object({ completionTokens: z.number().nonnegative().nullable() })
      .nullable(),
    raw: z.string().nullable(),
  })
  .passthrough()

type Row = z.infer<typeof rowSchema>

const retryableStates = new Set([
  'aborted',
  'gateway-error',
  'rate-limit',
  'truncated',
  'invalid-protocol',
])

const jobFor = (route: string, task: P1Task): Job => {
  return {
    route,
    id: task.id,
    kind: 'text',
    prompt: task.prompt,
    expected: task.scoring.kind === 'exact' ? task.scoring.expected : null,
    png: null,
    hash: null,
    key: `${route}|${task.id}`,
  }
}

function effectiveValid(row: Row): boolean {
  if (row.state === 'valid') return true
  return (
    row.state === 'identity-mismatch' &&
    identityConsistent(row.route, row.identity) &&
    row.finish === 'stop' &&
    (row.raw ?? '').trim().length > 0
  )
}

async function main() {
  const { values } = parseArgs({
    options: {
      route: { type: 'string', multiple: true },
      task: { type: 'string', multiple: true },
      seed: { type: 'string' },
      run: { type: 'string' },
      live: { type: 'boolean' },
      resume: { type: 'boolean' },
      capabilities: { type: 'boolean' },
      'max-calls': { type: 'string' },
      'max-tokens': { type: 'string' },
      'max-output': { type: 'string' },
      timeout: { type: 'string' },
      deadline: { type: 'string' },
      concurrency: { type: 'string' },
      retries: { type: 'string' },
      'global-gap': { type: 'string' },
      'provider-gap': { type: 'string' },
    },
  })
  const seed = numeric(p1DefaultSeed, 0, 0xffffffff).parse(values.seed)
  const name = z
    .string()
    .regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/)
    .parse(values.run ?? 'p1-dry-run')
  const maxOutput = numeric(4096, 512, 32768).parse(values['max-output'])
  const timeout = numeric(120_000, 1000, 300_000).parse(values.timeout)
  const cap = {
    maxCalls: numeric(0, 0, 20000).parse(values['max-calls']),
    maxTokens: numeric(0, 0, 1_000_000_000).parse(values['max-tokens']),
  }
  const retries = numeric(1, 0, 3).parse(values.retries)
  const concurrency = numeric(1, 1, 4).parse(values.concurrency)
  const globalGap = numeric(500, 0, 60_000).parse(values['global-gap'])
  const providerGap = numeric(1000, 0, 60_000).parse(values['provider-gap'])
  const deadline = numeric(3_600_000, 1000, 7_200_000).parse(values.deadline)
  const routes = values.route ?? [...p1DefaultRoutes]
  const tasks = values.task
    ? p1Tasks.filter((task) => values.task?.includes(task.id))
    : [...p1Tasks]
  if (!tasks.length)
    throw new Error(
      `Expected at least one known task: ${p1Tasks.map((task) => task.id).join(', ')}`,
    )
  if (new Set(routes).size !== routes.length)
    throw new Error('Expected unique routes')
  if (values.live && (!values.run || !cap.maxCalls || !cap.maxTokens))
    throw new Error(
      'Live requires --run, --max-calls and --max-tokens authorized by the operator',
    )

  const jobs = routes.flatMap((route) =>
    tasks.map((task) => jobFor(route, task)),
  )
  const frozen = {
    suiteVersion: p1SuiteVersion,
    seed,
    routes,
    tasks,
    maxOutput,
    timeout,
    system: neutralSystem,
  }
  const manifestHash = createHash('sha256')
    .update(JSON.stringify(frozen))
    .digest('hex')
  const directory = join('test-results', 'p1', name)
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const lock = join(directory, '.lock')
  mkdirSync(lock)
  try {
    const journal = join(directory, 'attempts.jsonl')
    const manifestPath = join(directory, 'manifest.json')
    const manifest = JSON.stringify({ hash: manifestHash, ...frozen }, null, 2)
    if (values.resume) {
      if (readFileSync(manifestPath, 'utf8') !== manifest)
        throw new Error(
          'Checkpoint manifest differs from requested configuration',
        )
    } else {
      writeFileSync(manifestPath, manifest, { flag: 'wx', mode: 0o600 })
    }

    const history = new Map<string, Row[]>()
    const spent = { calls: 0, reserved: 0 }
    const pending = new Set<string>()
    const save = (row: Row) => {
      if (row.state === 'reserved') {
        pending.add(row.key)
        spent.calls++
        spent.reserved += row.reservation
        return
      }
      if (!pending.delete(row.key))
        throw new Error('Checkpoint result lacks reservation')
      const prior = history.get(row.key) ?? []
      prior.push(row)
      history.set(row.key, prior)
    }
    if (values.resume) {
      try {
        for (const line of readFileSync(journal, 'utf8')
          .split('\n')
          .filter(Boolean))
          save(rowSchema.parse(JSON.parse(line)))
      } catch (error) {
        if (
          !(
            error instanceof Error &&
            'code' in error &&
            error.code === 'ENOENT'
          )
        )
          throw error
      }
    }
    const append = (row: Row) => {
      appendFileSync(journal, `${JSON.stringify(row)}\n`, { mode: 0o600 })
      save(row)
    }

    const listing = await discoverGatewayModels({
      timeoutMs: Math.min(timeout, 8000),
    }).catch(() => [] as Awaited<ReturnType<typeof discoverGatewayModels>>)
    const stop = new AbortController()
    const cancel = () => stop.abort()
    process.on('SIGINT', cancel)
    process.on('SIGTERM', cancel)
    const timer = setTimeout(cancel, deadline)
    let nextGlobal = Date.now()
    const nextProvider = new Map<string, number>()
    const reservationFor = (job: Job) =>
      maxOutput + Buffer.byteLength(neutralSystem + job.prompt) + 256

    try {
      if (values.live) {
        const execute = async (job: Job) => {
          const previous = history.get(job.key) ?? []
          const last = previous.at(-1)
          if (
            last &&
            !retryableStates.has(last.state) &&
            last.state !== 'reserved'
          )
            return
          const reservation = reservationFor(job)
          const provider = job.route.split('/')[0]
          let retryAfter = last ? Date.parse(last.at) + last.retryMs : 0
          for (
            let attempt = 0;
            attempt <= retries && !stop.signal.aborted;
            attempt++
          ) {
            const time = Math.max(
              Date.now(),
              nextGlobal,
              nextProvider.get(provider) ?? 0,
              retryAfter,
            )
            nextGlobal = time + globalGap
            nextProvider.set(provider, time + providerGap)
            try {
              await delay(Math.max(0, time - Date.now()), undefined, {
                signal: stop.signal,
              })
            } catch {
              break
            }
            if (
              spent.calls >= cap.maxCalls ||
              spent.reserved + reservation > cap.maxTokens
            ) {
              stop.abort()
              break
            }
            append({
              key: job.key,
              at: new Date().toISOString(),
              route: job.route,
              taskId: job.id,
              state: 'reserved',
              reservation,
              points: null,
              retryMs: 0,
              latencyMs: 0,
              identity: null,
              finish: null,
              usage: null,
              raw: null,
            })
            const result = await evaluateGatewayJob(
              job,
              maxOutput,
              AbortSignal.any([stop.signal, AbortSignal.timeout(timeout)]),
              fetch,
            )
            const completionTokens = result.usage?.outputTokens ?? null
            append({
              key: job.key,
              at: new Date().toISOString(),
              route: job.route,
              taskId: job.id,
              state: result.state,
              reservation,
              points: result.points,
              retryMs: result.retryMs,
              latencyMs: result.latencyMs,
              identity: result.identity,
              finish: result.finish,
              usage: { completionTokens },
              raw: result.raw ? result.raw.slice(0, 4000) : null,
            })
            if (!retryableStates.has(result.state)) break
            retryAfter = Date.now() + Math.max(result.retryMs, providerGap)
          }
        }
        const queue = [...jobs]
        let cursor = 0
        await Promise.all(
          Array.from({ length: concurrency }, async () => {
            while (!stop.signal.aborted) {
              const job = queue[cursor++]
              if (!job) return
              await execute(job)
            }
          }),
        )
      }
    } finally {
      clearTimeout(timer)
      process.off('SIGINT', cancel)
      process.off('SIGTERM', cancel)
    }

    const capabilityPath = join(directory, 'capabilities.json')
    let capabilities: Record<string, P1Capability> = {}
    try {
      capabilities = z
        .record(z.string(), p1CapabilitySchema)
        .parse(JSON.parse(readFileSync(capabilityPath, 'utf8')))
    } catch {
      capabilities = {}
    }
    if (values.capabilities && values.live) {
      const baseUrl = process.env.NINE_ROUTER_BASE_URL
      const apiKey = process.env.NINE_ROUTER_API_KEY
      if (!baseUrl || !apiKey)
        throw new Error('9Router gateway belum dikonfigurasi')
      for (const route of routes.filter((route) => routeMetadata(route))) {
        capabilities[route] = await probeCapabilities(
          route,
          { baseUrl, apiKey, fetchImpl: fetch, timeoutMs: timeout },
          listing,
          seed,
        )
      }
      writeFileSync(capabilityPath, JSON.stringify(capabilities, null, 2), {
        mode: 0o600,
      })
    }

    const latest = (key: string) => history.get(key)?.at(-1)
    const canonicalRows = [...history.entries()]
      .map(([key, rows]) => ({ key, row: rows.at(-1) }))
      .filter((entry): entry is { key: string; row: Row } => !!entry.row)
      .sort((a, b) => a.key.localeCompare(b.key))
      .map((entry) => entry.row)
    const attemptsHash = createHash('sha256')
      .update(JSON.stringify(canonicalRows))
      .digest('hex')

    const scored = routes.map((route) => {
      const results = new Map<string, P1TaskResult>()
      for (const task of tasks) {
        const row = latest(`${route}|${task.id}`)
        if (!row || !effectiveValid(row)) continue
        results.set(task.id, {
          points: scoreTask(task, row.raw ?? ''),
          latencyMs: row.latencyMs,
          completionTokens: row.usage?.completionTokens ?? null,
        })
      }
      return summarizeModel(route, tasks, results)
    })
    const ranked = rankModels(scored)
    const reportRoutes = ranked.map((row) => {
      const result = toRouteResult(row.route, row)
      return { ...result, capabilities: capabilities[row.route] ?? null }
    })
    const report = p1ReportSchema.parse({
      version: 1,
      run: name,
      suiteVersion: p1SuiteVersion,
      seed,
      generatedAt: new Date().toISOString(),
      manifestHash,
      attemptsHash,
      routes: reportRoutes,
    })
    writeFileSync(
      join(directory, 'report.json'),
      JSON.stringify({ ...report, evidenceRef: evidenceRef(report) }, null, 2),
      { mode: 0o600 },
    )
    const header =
      '| Route | Tasks | Coding | Reason | Instr | Fact | Indo | Speed | Tok-eff | Weighted | Tier | Credit |'
    const lines = report.routes.map((route) =>
      [
        route.route,
        `${route.validTasks}/${route.plannedTasks}`,
        route.categories.coding?.toFixed(1) ?? '—',
        route.categories.reasoning?.toFixed(1) ?? '—',
        route.categories.instruction?.toFixed(1) ?? '—',
        route.categories.factual?.toFixed(1) ?? '—',
        route.categories.indonesian?.toFixed(1) ?? '—',
        route.speedScore ?? '—',
        route.tokenEfficiencyScore ?? '—',
        route.weightedScore ?? '—',
        route.tier,
        route.credit ?? '—',
      ].join(' | '),
    )
    writeFileSync(
      join(directory, 'report.md'),
      [
        '# P1 benchmark',
        `Run: ${name}`,
        `Suite: ${p1SuiteVersion} (${manifestHash})`,
        `Evidence: ${evidenceRef(report)}`,
        `Calls: ${spent.calls}. Modes: ${values.live ? 'live' : 'dry-run'}.`,
        '',
        header,
        header.replace(/[^|]+/g, '---'),
        ...lines.map((line) => `| ${line} |`),
      ].join('\n'),
      { mode: 0o600 },
    )
    console.log(
      JSON.stringify({
        directory,
        run: name,
        mode: values.live ? 'live' : 'dry-run',
        planned: jobs.length,
        calls: spent.calls,
        cap,
        routes: report.routes.map((row) => ({
          route: row.route,
          valid: `${row.validTasks}/${row.plannedTasks}`,
          weighted: row.weightedScore,
          tier: row.tier,
        })),
      }),
    )
    const incomplete = report.routes.some(
      (row) => routeMetadata(row.route) && !row.complete,
    )
    if (values.live && incomplete) process.exitCode = 2
  } finally {
    rmdirSync(lock)
  }
}

if (import.meta.main)
  await main().catch((error) => {
    console.error(
      `P1 run failed: ${error instanceof Error ? error.message : 'unknown error'}`,
    )
    process.exitCode = 1
  })
