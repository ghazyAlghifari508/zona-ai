import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'
import { env } from '../env.server'

if (typeof window !== 'undefined') {
  throw new Error('src/lib/r2/client.ts is server-only')
}

export type StoredObjectLocator = {
  bucket: string
  key: string
}

export type PutStoredObjectInput = StoredObjectLocator & {
  body: Uint8Array
  contentType: string
}

const s3 = new S3Client({
  region: 'auto',
  endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: env.R2_ACCESS_KEY_ID,
    secretAccessKey: env.R2_SECRET_ACCESS_KEY,
  },
})

function assertSafeKey(key: string): void {
  if (!key || typeof key !== 'string' || key.trim() === '') {
    throw new Error('Invalid storage key: empty')
  }
  if (key.includes('..') || key.startsWith('/') || key.startsWith('\\')) {
    throw new Error('Invalid storage key: path traversal detected')
  }
}

export async function putObject({
  bucket,
  key,
  body,
  contentType,
}: PutStoredObjectInput): Promise<void> {
  assertSafeKey(key)
  await s3.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: body,
      ContentType: contentType,
    }),
  )
}

export async function getObject({
  bucket,
  key,
  signal,
  maxBytes,
}: StoredObjectLocator & { signal?: AbortSignal; maxBytes?: number }): Promise<{
  body: Buffer
  contentType: string
}> {
  assertSafeKey(key)
  const response = await s3.send(
    new GetObjectCommand({
      Bucket: bucket,
      Key: key,
    }),
    { abortSignal: signal ?? AbortSignal.timeout(15_000) },
  )
  if (
    maxBytes !== undefined &&
    response.ContentLength !== undefined &&
    response.ContentLength > maxBytes
  ) {
    response.Body?.transformToWebStream()
      .cancel()
      .catch(() => {})
    throw new Error('Stored file exceeds document size limit')
  }
  let bytes: Uint8Array = new Uint8Array()
  if (response.Body && maxBytes !== undefined) {
    const reader = response.Body.transformToWebStream().getReader()
    const parts: Uint8Array[] = []
    let length = 0
    const abort = () => {
      void reader.cancel().catch(() => {})
    }
    signal?.addEventListener('abort', abort, { once: true })
    try {
      while (true) {
        signal?.throwIfAborted()
        const { value, done } = await reader.read()
        if (done) break
        length += value.byteLength
        if (length > maxBytes)
          throw new Error('Stored file exceeds document size limit')
        parts.push(value)
      }
      signal?.throwIfAborted()
      bytes = Buffer.concat(parts, length)
    } finally {
      signal?.removeEventListener('abort', abort)
      abort()
    }
  } else if (response.Body) {
    bytes = await response.Body.transformToByteArray()
  }

  return {
    body: Buffer.from(bytes),
    contentType: response.ContentType ?? 'application/octet-stream',
  }
}

export async function deleteObject({
  bucket,
  key,
}: StoredObjectLocator): Promise<void> {
  assertSafeKey(key)
  await s3.send(
    new DeleteObjectCommand({
      Bucket: bucket,
      Key: key,
    }),
  )
}

export const _s3 = s3
