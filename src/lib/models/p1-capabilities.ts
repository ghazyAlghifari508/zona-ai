import { z } from 'zod'
import { buildVisionSuite } from './p3-vision'

export const p1CapabilitySchema = z
  .object({
    text: z.boolean(),
    streaming: z.boolean(),
    reasoning: z.boolean(),
    vision: z.boolean(),
    tools: z.boolean(),
    structuredOutput: z.boolean(),
    firstTokenMs: z.number().int().nonnegative().nullable(),
    contextVerifiedTokens: z.number().int().nonnegative(),
    contextAdvertisedTokens: z.number().int().positive().nullable(),
    maxOutputTokens: z.number().int().positive().nullable(),
    notes: z.array(z.string()),
  })
  .strict()

export type P1Capability = z.infer<typeof p1CapabilitySchema>

export interface P1GatewayConfig {
  baseUrl: string
  apiKey: string
  fetchImpl: typeof fetch
  timeoutMs: number
}

interface Completion {
  status: number
  body: Record<string, unknown>
}

async function complete(
  config: P1GatewayConfig,
  route: string,
  payload: Record<string, unknown>,
): Promise<Completion> {
  const response = await config.fetchImpl(
    `${config.baseUrl.replace(/\/+$/, '')}/chat/completions`,
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${config.apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ model: route, stream: false, ...payload }),
      signal: AbortSignal.timeout(config.timeoutMs),
    },
  )
  const text = await response.text()
  let body: Record<string, unknown> = {}
  try {
    body = JSON.parse(text)
  } catch {
    /* Non-JSON bodies are recorded as-is by callers via status only. */
  }
  return { status: response.status, body }
}

const messageOf = (body: Record<string, unknown>) =>
  ((
    body.choices as Array<{ message?: Record<string, unknown> }> | undefined
  )?.[0]?.message ?? {}) as Record<string, unknown>

const contentOf = (body: Record<string, unknown>) => {
  const content = messageOf(body).content
  return typeof content === 'string' ? content : ''
}

const servedModel = (body: Record<string, unknown>) =>
  typeof body.model === 'string' ? body.model : null

const canonical = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

export function identityConsistent(
  route: string,
  served: string | null,
): boolean {
  if (!served) return false
  const expected = canonical(route.split('/').slice(1).join('/'))
  const reported = canonical(served)
  return (
    expected === reported ||
    expected.startsWith(reported) ||
    reported.startsWith(expected)
  )
}

const needleCode = (seed: number) => `ZONA-${seed}-NEEDLE`

export function buildContextProbe(seed: number, targetTokens = 6000) {
  const filler =
    'Observasi lapangan menunjukkan stasiun cuaca mencatat suhu permukaan, kelembapan, dan tekanan udara setiap jam. '
  const code = needleCode(seed)
  const sentence = `${filler}Catatan akses: kode gudang adalah ${code}. `
  const repetitions = Math.max(
    10,
    Math.floor(targetTokens / Math.max(1, sentence.length / 4)),
  )
  const parts = Array.from({ length: repetitions }, (_, index) =>
    index === Math.floor(repetitions / 2) ? sentence : filler,
  )
  return {
    code,
    document: parts.join(''),
    prompt:
      'Return only the access code found in the document as a JSON string, without explanation.',
  }
}

export async function probeCapabilities(
  route: string,
  config: P1GatewayConfig,
  seed = 20261221,
): Promise<P1Capability> {
  const notes: string[] = []
  const numberOrNull = (value: unknown) =>
    typeof value === 'number' && Number.isFinite(value) && value > 0
      ? Math.floor(value)
      : null
  const advertised = new Map<
    string,
    { context: number | null; maxOutput: number | null }
  >()
  try {
    const response = await config.fetchImpl(
      `${config.baseUrl.replace(/\/+$/, '')}/models`,
      {
        headers: { authorization: `Bearer ${config.apiKey}` },
        signal: AbortSignal.timeout(Math.min(config.timeoutMs, 8000)),
      },
    )
    const payload: unknown = response.ok ? await response.json() : null
    const data =
      payload && typeof payload === 'object'
        ? (payload as { data?: unknown }).data
        : null
    for (const item of Array.isArray(data) ? data : []) {
      if (!item || typeof item !== 'object') continue
      const record = item as Record<string, unknown>
      if (typeof record.id !== 'string') continue
      const capabilities =
        record.capabilities && typeof record.capabilities === 'object'
          ? (record.capabilities as Record<string, unknown>)
          : undefined
      advertised.set(record.id, {
        context:
          numberOrNull(record.context_length) ??
          numberOrNull(record.context_window) ??
          numberOrNull(capabilities?.contextWindow),
        maxOutput:
          numberOrNull(record.max_completion_tokens) ??
          numberOrNull(record.max_output) ??
          numberOrNull(capabilities?.maxOutput),
      })
    }
  } catch {
    /* An unreachable listing leaves the advertised limits unknown. */
  }
  const modelKey = route.split('/').slice(1).join('/')
  const meta =
    advertised.get(route) ??
    [...advertised.entries()].find(
      ([id]) => id === modelKey || id.endsWith(`/${modelKey}`),
    )?.[1] ??
    null
  const maxTokens = 2048

  const basic = await complete(config, route, {
    messages: [
      {
        role: 'user',
        content:
          'A train leaves at 14:40 and takes 95 minutes. What time does it arrive? Return only HH:MM.',
      },
    ],
    max_tokens: maxTokens,
  })
  const basicUsage = basic.body.usage as Record<string, unknown> | undefined
  const basicCompletionTokens =
    typeof basicUsage?.completion_tokens === 'number'
      ? basicUsage.completion_tokens
      : 0
  const hasReasoningContent =
    typeof messageOf(basic.body).reasoning_content === 'string' &&
    String(messageOf(basic.body).reasoning_content).length > 0
  const hiddenReasoning =
    basic.status === 200 &&
    basicCompletionTokens >= 50 &&
    contentOf(basic.body).trim().length <= 200
  const reasoning = hasReasoningContent || hiddenReasoning
  const text =
    basic.status === 200 &&
    (contentOf(basic.body).trim().length > 0 || reasoning)
  if (!text)
    notes.push(
      `text probe failed: HTTP ${basic.status} served=${servedModel(basic.body) ?? 'unknown'}`,
    )
  notes.push(
    reasoning
      ? `reasoning observed (${basicCompletionTokens} completion tokens for a short answer)`
      : 'no reasoning observed',
  )

  const streamResponse = await config.fetchImpl(
    `${config.baseUrl.replace(/\/+$/, '')}/chat/completions`,
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${config.apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: route,
        stream: true,
        messages: [{ role: 'user', content: 'Count from 1 to 5.' }],
        max_tokens: maxTokens,
      }),
      signal: AbortSignal.timeout(config.timeoutMs),
    },
  )
  const streamStarted = Date.now()
  let streamText = ''
  let firstTokenMs: number | null = null
  const reader = streamResponse.body?.getReader()
  if (reader) {
    const decoder = new TextDecoder()
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      streamText += decoder.decode(value, { stream: true })
      if (firstTokenMs === null && streamText.includes('data: '))
        firstTokenMs = Date.now() - streamStarted
    }
  }
  const streaming =
    streamResponse.status === 200 &&
    streamText.split('\n').some((line) => line.startsWith('data: '))

  const tools = await complete(config, route, {
    messages: [
      {
        role: 'user',
        content: 'What is the weather in Jakarta right now? Use the tool.',
      },
    ],
    max_tokens: maxTokens,
    tools: [
      {
        type: 'function',
        function: {
          name: 'get_weather',
          description: 'Get current weather for a city',
          parameters: {
            type: 'object',
            properties: { city: { type: 'string' } },
            required: ['city'],
          },
        },
      },
    ],
    tool_choice: 'auto',
  })
  const toolCalls = messageOf(tools.body).tool_calls
  const toolSupport = Array.isArray(toolCalls) && toolCalls.length > 0
  if (!toolSupport) notes.push(`tool probe failed: HTTP ${tools.status}`)

  const structured = await complete(config, route, {
    messages: [
      { role: 'user', content: 'Return the object {"name":"zona","count":3}.' },
    ],
    max_tokens: maxTokens,
    response_format: {
      type: 'json_schema',
      json_schema: {
        name: 'probe',
        strict: true,
        schema: {
          type: 'object',
          properties: { name: { type: 'string' }, count: { type: 'integer' } },
          required: ['name', 'count'],
          additionalProperties: false,
        },
      },
    },
  })
  let structuredOutput = false
  try {
    const parsed: unknown = JSON.parse(contentOf(structured.body))
    structuredOutput =
      typeof parsed === 'object' &&
      parsed !== null &&
      (parsed as { name?: unknown }).name === 'zona' &&
      (parsed as { count?: unknown }).count === 3
  } catch {
    structuredOutput = false
  }
  if (!structuredOutput)
    notes.push(`structured output probe failed: HTTP ${structured.status}`)

  const visionCase = buildVisionSuite(seed)[1]
  const vision = await complete(config, route, {
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: visionCase.prompt },
          {
            type: 'image_url',
            image_url: {
              url: `data:image/png;base64,${visionCase.png.toString('base64')}`,
            },
          },
        ],
      },
    ],
    max_tokens: maxTokens,
  })
  const visionServed = servedModel(vision.body)
  const visionIdentity = identityConsistent(route, visionServed)
  const visionAnswer = contentOf(vision.body)
  const visionSupported =
    visionIdentity &&
    vision.status === 200 &&
    visionAnswer.includes(String(visionCase.expected))
  if (!visionIdentity)
    notes.push(
      `vision not attributed to route: served=${visionServed ?? 'unknown'}`,
    )
  else if (!visionSupported)
    notes.push(`vision answered incorrectly: ${visionAnswer.slice(0, 80)}`)

  const context = buildContextProbe(seed)
  const contextResult = await complete(config, route, {
    messages: [
      { role: 'user', content: `${context.document}\n\n${context.prompt}` },
    ],
    max_tokens: maxTokens,
  })
  const contextAnswer = contentOf(contextResult.body)
  const contextVerifiedTokens = contextAnswer.includes(context.code)
    ? Number(
        (contextResult.body.usage as Record<string, unknown> | undefined)
          ?.prompt_tokens ?? 0,
      )
    : 0
  if (!contextVerifiedTokens)
    notes.push(
      `context needle not retrieved at ~${Math.round(context.document.length / 4)} tokens: HTTP ${contextResult.status}`,
    )

  return p1CapabilitySchema.parse({
    text,
    streaming,
    reasoning,
    vision: visionSupported,
    tools: toolSupport,
    structuredOutput,
    firstTokenMs,
    contextVerifiedTokens,
    contextAdvertisedTokens: meta?.context ?? null,
    maxOutputTokens: meta?.maxOutput ?? null,
    notes,
  })
}
