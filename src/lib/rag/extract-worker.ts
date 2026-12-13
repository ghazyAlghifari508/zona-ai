import { parentPort } from 'node:worker_threads'
import { extractDocumentContent } from './extract-content'

const port = parentPort
if (!port) throw new Error('Document worker requires a parent')

port.once('message', async (job: { bytes: Uint8Array; mimeType: string }) => {
  try {
    const content = await extractDocumentContent(job.bytes, job.mimeType)
    port.postMessage(content.length <= 400_000 ? content : null)
  } catch {
    port.postMessage(null)
  }
})
