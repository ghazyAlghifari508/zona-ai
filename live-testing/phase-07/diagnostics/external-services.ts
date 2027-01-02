/**
 * Phase 07 read-only external dependency check: R2 bucket reachability and
 * Tavily search key validity. No writes to R2; one minimal Tavily query.
 */
import { S3Client, ListObjectsV2Command } from '@aws-sdk/client-s3'

const accountId = process.env.R2_ACCOUNT_ID ?? ''
const bucket = process.env.R2_BUCKET_NAME ?? ''
const endpoint = `https://${accountId}.r2.cloudflarestorage.com`

const s3 = new S3Client({
  region: 'auto',
  endpoint,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID ?? '',
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY ?? '',
  },
})

try {
  const out = await s3.send(new ListObjectsV2Command({ Bucket: bucket, MaxKeys: 5 }))
  console.log(`R2 OK bucket=${bucket} keyCount(sample)=${out.KeyCount ?? 0}`)
  for (const o of out.Contents ?? []) console.log(`  - ${o.Key} (${o.Size}b)`)
} catch (err) {
  console.log('R2 FAIL', (err as Error).name, (err as Error).message)
}

try {
  const res = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      api_key: process.env.TAVILY_API_KEY,
      query: 'ping connectivity',
      max_results: 1,
      search_depth: 'basic',
    }),
  })
  const json = (await res.json()) as { results?: unknown[]; detail?: unknown }
  console.log(
    `TAVILY HTTP ${res.status} results=${Array.isArray(json.results) ? json.results.length : 'n/a'}`,
  )
  if (!res.ok) console.log('TAVILY detail:', JSON.stringify(json.detail ?? json).slice(0, 300))
} catch (err) {
  console.log('TAVILY FAIL', (err as Error).message)
}
