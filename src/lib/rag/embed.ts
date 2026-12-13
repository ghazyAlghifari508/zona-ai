import { z } from 'zod'
import { env } from '../env.server'
import { EMBEDDING_DIMENSION } from '../utils/constants'
import { throwZonaError } from '../utils/errors'

const embeddingResponse = z.object({
  data: z.array(
    z.object({
      index: z.number().int().nonnegative().optional(),
      embedding: z.array(z.number()).length(EMBEDDING_DIMENSION),
    }),
  ),
})

export async function embedTexts(
  texts: string[],
  signal?: AbortSignal,
): Promise<number[][]> {
  const base = env.EMBEDDING_BASE_URL ?? env.NINE_ROUTER_BASE_URL
  const sameGateway =
    new URL(base).origin === new URL(env.NINE_ROUTER_BASE_URL).origin
  const apiKey =
    env.EMBEDDING_API_KEY ?? (sameGateway ? env.NINE_ROUTER_API_KEY : undefined)
  const deadline = AbortSignal.timeout(15_000)
  let response: Response
  try {
    response = await fetch(`${base.replace(/\/$/, '')}/embeddings`, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
      body: JSON.stringify({ model: env.EMBEDDING_MODEL, input: texts }),
    })
  } catch {
    if (env.NODE_ENV !== 'production' && !signal?.aborted)
      return texts.map(() => Array<number>(EMBEDDING_DIMENSION).fill(0.1))
    throwZonaError('ERR-014')
  }
  if (!response.ok) throwZonaError('ERR-014')
  const parsed = embeddingResponse.safeParse(
    await response.json().catch(() => null),
  )
  if (!parsed.success || parsed.data.data.length !== texts.length)
    throwZonaError('ERR-014')

  const indexed = parsed.data.data.map((item, position) => ({
    ...item,
    index: item.index ?? position,
  }))
  indexed.sort((a, b) => a.index - b.index)
  if (indexed.some(({ index }, position) => index !== position))
    throwZonaError('ERR-014')
  return indexed.map(({ embedding }) => embedding)
}

export async function embedQuery(query: string): Promise<number[]> {
  const [embedding] = await embedTexts([query])
  return embedding
}
