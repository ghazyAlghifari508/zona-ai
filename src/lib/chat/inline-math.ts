const FENCE = /^\s{0,3}(`{3,}|~{3,})/

const MATH_SIGNAL = /[\\^_=<>/+*(){}|]/

const SINGLE_LETTER = /^[A-Za-z]$/

const MAX_INLINE_MATH_LENGTH = 200

function isMathCandidate(inner: string): boolean {
  if (inner.length === 0 || inner.length > MAX_INLINE_MATH_LENGTH) return false
  if (/[\n\r$]/.test(inner)) return false
  if (inner.trim() !== inner) return false
  if (SINGLE_LETTER.test(inner)) return true
  if (!MATH_SIGNAL.test(inner)) return false
  return /[A-Za-z\\]/.test(inner) || /\d\s*[+*/^-]/.test(inner)
}

function transformSegment(segment: string): string {
  if (
    !segment.includes('$') &&
    !segment.includes('\\(') &&
    !segment.includes('\\[')
  ) {
    return segment
  }
  let out = ''
  let index = 0
  while (index < segment.length) {
    if (segment.startsWith('\\(', index)) {
      const close = segment.indexOf('\\)', index + 2)
      if (close !== -1) {
        const inner = segment.slice(index + 2, close).trim()
        if (inner.length > 0) {
          out += `$$${inner}$$`
          index = close + 2
          continue
        }
      }
      out += '\\('
      index += 2
      continue
    }
    if (segment.startsWith('\\[', index)) {
      const close = segment.indexOf('\\]', index + 2)
      if (close !== -1) {
        const inner = segment.slice(index + 2, close).trim()
        if (inner.length > 0) {
          out += `\n\n$$\n${inner}\n$$\n\n`
          index = close + 2
          continue
        }
      }
      out += '\\['
      index += 2
      continue
    }
    if (segment[index] !== '$') {
      out += segment[index]
      index += 1
      continue
    }
    if (segment[index + 1] === '$') {
      const close = segment.indexOf('$$', index + 2)
      if (close === -1) {
        out += segment.slice(index)
        break
      }
      out += segment.slice(index, close + 2)
      index = close + 2
      continue
    }
    const close = segment.indexOf('$', index + 1)
    if (close === -1 || segment[close + 1] === '$') {
      out += segment.slice(index, close === -1 ? undefined : close + 1)
      index = close === -1 ? segment.length : close + 1
      continue
    }
    const inner = segment.slice(index + 1, close)
    if (isMathCandidate(inner)) {
      out += `$$${inner}$$`
      index = close + 1
      continue
    }
    out += '$'
    index += 1
  }
  return out
}

type LineSegment = { text: string; code: boolean }

function splitInlineCode(line: string): LineSegment[] {
  const segments: LineSegment[] = []
  let index = 0
  let cursor = 0
  while (cursor < line.length) {
    if (line[cursor] !== '`') {
      cursor += 1
      continue
    }
    let runEnd = cursor
    while (line[runEnd] === '`') runEnd += 1
    const marker = line.slice(cursor, runEnd)
    const closeAt = line.indexOf(marker, runEnd)
    if (closeAt === -1) break
    if (cursor > index) {
      segments.push({ text: line.slice(index, cursor), code: false })
    }
    const end = closeAt + marker.length
    segments.push({ text: line.slice(cursor, end), code: true })
    index = end
    cursor = end
  }
  if (index < line.length) {
    segments.push({ text: line.slice(index), code: false })
  }
  return segments
}

export function normalizeInlineMath(text: string): string {
  if (!text.includes('$') && !text.includes('\\(') && !text.includes('\\[')) {
    return text
  }
  let fenceMarker: string | null = null
  const output: string[] = []
  for (const line of text.split('\n')) {
    if (fenceMarker) {
      output.push(line)
      if (line.trimStart().startsWith(fenceMarker)) fenceMarker = null
      continue
    }
    const opening = FENCE.exec(line)
    if (opening) {
      fenceMarker = opening[1]
      output.push(line)
      continue
    }
    output.push(
      splitInlineCode(line)
        .map((segment) =>
          segment.code ? segment.text : transformSegment(segment.text),
        )
        .join(''),
    )
  }
  return output.join('\n')
}
