import { resolve } from 'node:path'
import { Worker } from 'node:worker_threads'
import { env } from '../env.server'
import { getObject } from '../r2/client'
import { MAX_FILE_SIZE_BYTES } from '../utils/constants'
import { throwZonaError } from '../utils/errors'
import { extractDocumentContent } from './extract-content'

async function extractInWorker(
  bytes: Uint8Array,
  mimeType: string,
  signal: AbortSignal,
): Promise<string> {
  signal.throwIfAborted()
  const worker = new Worker(resolve('.output/server/rag/extract-worker.js'), {
    env: { NODE_ENV: 'production' },
  })
  const result = Promise.withResolvers<string>()
  const abort = () => result.reject(signal.reason)
  signal.addEventListener('abort', abort, { once: true })
  worker.once('message', (value: unknown) => {
    if (typeof value === 'string') result.resolve(value)
    else result.reject(new Error('Invalid document'))
  })
  worker.once('error', result.reject)
  worker.once('exit', () => result.reject(new Error('Document worker exited')))
  try {
    worker.postMessage({ bytes, mimeType })
    return await result.promise
  } finally {
    signal.removeEventListener('abort', abort)
    await worker.terminate()
  }
}

export async function extractText({
  r2Bucket,
  r2Key,
  mimeType,
  signal = AbortSignal.timeout(env.DOCUMENT_TIMEOUT_MS),
}: {
  r2Bucket: string
  r2Key: string
  mimeType: string
  signal?: AbortSignal
}): Promise<string> {
  if (mimeType.startsWith('image/')) return ''
  try {
    const { body } = await getObject({
      bucket: r2Bucket,
      key: r2Key,
      signal,
      maxBytes: MAX_FILE_SIZE_BYTES,
    })
    const bytes = new Uint8Array(body)
    const text =
      env.NODE_ENV === 'production'
        ? await extractInWorker(bytes, mimeType, signal)
        : await extractDocumentContent(bytes, mimeType)
    if (text.length > 400_000)
      throw new Error('Document exceeds extraction limit')
    return text
  } catch {
    throwZonaError('ERR-013')
  }
}
