import { MAX_DOCUMENT_SPEC_BYTES } from './limits'

const FENCE_TAG = 'zona-document'
const OPENING_RE = /^[ \t]{0,3}(`{3,})[ \t]*zona-document[ \t]*$/i
const CLOSING_RE = (markerLen: number) =>
  new RegExp(`^[ \\t]{0,3}\`{${markerLen},}[ \\t]*$`)

export type DocumentFenceInterceptor = {
  push(chunk: string): void
  flush(): void
  hasSawFence(): boolean
  isOversize(): boolean
}

/**
 * Intercepts a `zona-document` fenced JSON block out of a streaming text
 * response so raw structured JSON is never leaked into visible assistant prose.
 * All text outside the fence passes through untouched.
 */
export function createDocumentFenceInterceptor(handlers: {
  onText: (delta: string) => void
  onFenceStart: () => void
  onFormatDetected?: (format: 'pdf' | 'docx' | 'xlsx') => void
  onFenceComplete: (rawJson: string) => void
  onFenceOverflow: () => void
  maxBytes?: number
}): DocumentFenceInterceptor {
  const maxBytes = handlers.maxBytes ?? MAX_DOCUMENT_SPEC_BYTES
  let lineBuffer = ''
  let inOtherFenceLen = 0
  let inDocFenceLen = 0
  let docBuffer: string[] = []
  let docBytes = 0
  let overflowed = false
  let sawFence = false
  let detectedFormat: 'pdf' | 'docx' | 'xlsx' | null = null

  const emitLine = (lineWithNewline: string) => {
    const lineWithoutEnding = lineWithNewline.replace(/\r?\n$/, '')
    const hasNewline = lineWithNewline.endsWith('\n')

    if (inDocFenceLen > 0) {
      if (CLOSING_RE(inDocFenceLen).test(lineWithoutEnding)) {
        inDocFenceLen = 0
        if (!overflowed) {
          const payload = docBuffer.join('').trim()
          docBuffer = []
          docBytes = 0
          handlers.onFenceComplete(payload)
        } else {
          docBuffer = []
          docBytes = 0
        }
        return
      }
      if (!overflowed) {
        docBytes += Buffer.byteLength(lineWithNewline, 'utf8')
        if (docBytes > maxBytes) {
          overflowed = true
          docBuffer = []
          handlers.onFenceOverflow()
        } else {
          docBuffer.push(lineWithNewline)
          if (!detectedFormat && handlers.onFormatDetected) {
            const match = /"format"\s*:\s*"(pdf|docx|xlsx)"/i.exec(
              lineWithNewline,
            )
            if (match) {
              detectedFormat = match[1].toLowerCase() as 'pdf' | 'docx' | 'xlsx'
              handlers.onFormatDetected(detectedFormat)
            }
          }
        }
      }
      return
    }

    if (inOtherFenceLen > 0) {
      if (CLOSING_RE(inOtherFenceLen).test(lineWithoutEnding)) {
        inOtherFenceLen = 0
      }
      handlers.onText(lineWithNewline)
      return
    }

    const docOpen = OPENING_RE.exec(lineWithoutEnding)
    if (docOpen) {
      sawFence = true
      detectedFormat = null
      inDocFenceLen = docOpen[1].length
      docBuffer = []
      docBytes = 0
      overflowed = false
      handlers.onFenceStart()
      return
    }

    const otherOpen = /^[ \t]{0,3}(`{3,})/.exec(lineWithoutEnding)
    if (otherOpen) {
      inOtherFenceLen = otherOpen[1].length
    }
    if (hasNewline || lineWithNewline.length > 0) {
      handlers.onText(lineWithNewline)
    }
  }

  return {
    push(chunk: string) {
      if (!chunk) return
      lineBuffer += chunk.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
      let newlineIdx = lineBuffer.indexOf('\n')
      while (newlineIdx !== -1) {
        const line = lineBuffer.slice(0, newlineIdx + 1)
        lineBuffer = lineBuffer.slice(newlineIdx + 1)
        emitLine(line)
        newlineIdx = lineBuffer.indexOf('\n')
      }
      // Stream normal prose immediately once we know the partial line cannot open a document fence.
      if (
        inDocFenceLen === 0 &&
        lineBuffer.length > 0 &&
        !lineBuffer.trimStart().startsWith('`')
      ) {
        handlers.onText(lineBuffer)
        lineBuffer = ''
      } else if (
        inDocFenceLen === 0 &&
        lineBuffer.length > FENCE_TAG.length + 12
      ) {
        handlers.onText(lineBuffer)
        lineBuffer = ''
      }
    },
    flush() {
      if (lineBuffer.length > 0) {
        const remaining = lineBuffer
        lineBuffer = ''
        emitLine(remaining)
      }
      if (inDocFenceLen > 0) {
        inDocFenceLen = 0
        if (!overflowed) {
          const payload = docBuffer.join('').trim()
          docBuffer = []
          docBytes = 0
          handlers.onFenceComplete(payload)
        }
      }
    },
    hasSawFence() {
      return sawFence
    },
    isOversize() {
      return overflowed
    },
  }
}

export function stripDocumentFenceFromText(text: string): string {
  if (!text?.toLowerCase().includes(FENCE_TAG)) return text
  const parts: string[] = []
  const interceptor = createDocumentFenceInterceptor({
    onText: (delta) => parts.push(delta),
    onFenceStart: () => {},
    onFenceComplete: () => {},
    onFenceOverflow: () => {},
  })
  interceptor.push(text)
  interceptor.flush()
  return parts
    .join('')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
