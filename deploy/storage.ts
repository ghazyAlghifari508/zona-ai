import { createReadStream, createWriteStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import {
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'

const prefix = 'zonallm/v1/'
const snapshotKey = /^zonallm\/v1\/\d{4}-\d{2}-\d{2}\.tar$/
const maxSize = 512 * 1024 * 1024
const env = process.env
const bucket = env.BACKUP_R2_BUCKET ?? ''
const client = new S3Client({
  region: 'auto',
  endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  forcePathStyle: true,
  requestChecksumCalculation: 'WHEN_REQUIRED',
  responseChecksumValidation: 'WHEN_REQUIRED',
  credentials: {
    accessKeyId: env.BACKUP_R2_ACCESS_KEY_ID ?? '',
    secretAccessKey: env.BACKUP_R2_SECRET_ACCESS_KEY ?? '',
  },
  maxAttempts: 2,
})
const options = { abortSignal: AbortSignal.timeout(180_000) }

async function prune() {
  const keys: string[] = []
  let cursor: string | undefined
  do {
    const page = await client.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: prefix,
        ContinuationToken: cursor,
      }),
      options,
    )
    for (const item of page.Contents ?? []) {
      if (item.Key && snapshotKey.test(item.Key)) keys.push(item.Key)
    }
    cursor = page.NextContinuationToken
  } while (cursor)

  const keep = Number(env.BACKUP_RETENTION ?? '7')
  for (const expired of keys.sort().reverse().slice(keep)) {
    await client.send(
      new DeleteObjectCommand({ Bucket: bucket, Key: expired }),
      options,
    )
  }
}

try {
  const [action, date, file] = process.argv.slice(2)
  const key = `${prefix}${date}.tar`
  if (!file || !snapshotKey.test(key)) throw new Error()
  if (action === 'upload') {
    const size = (await stat(file)).size
    if (size <= 0 || size > maxSize) throw new Error()
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: createReadStream(file),
        ContentLength: size,
        ContentType: 'application/x-tar',
      }),
      options,
    )
    await prune()
  } else if (action === 'download') {
    const object = await client.send(
      new GetObjectCommand({ Bucket: bucket, Key: key }),
      options,
    )
    if (!object.Body || !object.ContentLength || object.ContentLength > maxSize)
      throw new Error()
    await pipeline(
      object.Body.transformToWebStream(),
      createWriteStream(file, { flags: 'wx', mode: 0o600 }),
      { signal: options.abortSignal },
    )
  } else {
    throw new Error()
  }
} catch {
  console.error(
    'Backup storage operation failed. Check the private bucket, token permissions and R2 connectivity.',
  )
  process.exitCode = 1
} finally {
  client.destroy()
}
