const FENCE = /^\s{0,3}(`{3,}|~{3,})/

const DISPLAY_LINE = /^\\\[([\s\S]*?)\\\]$/

const NESTED_DELIMITER = /\\\(|\\\)|\\\[|\\\]/g

const MATH_SIGNAL = /[\\^_=<>/+*(){}|]/

const SINGLE_LETTER = /^[A-Za-z]$/

const MAX_INLINE_MATH_LENGTH = 200

// KaTeX rejects \(, \), \[, \] in math mode, so nested delimiters become literal brackets.
function sanitizeMathInner(inner: string): string {
  return inner.replace(NESTED_DELIMITER, (match) => match[1])
}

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
          out += `$$${sanitizeMathInner(inner)}$$`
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
          out += `$$${sanitizeMathInner(inner)}$$`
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
      out += `$$${sanitizeMathInner(segment.slice(index + 2, close))}$$`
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
      out += `$$${sanitizeMathInner(inner)}$$`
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

function displayMathLines(line: string): string[] | null {
  const trimmed = line.trim()
  const match = DISPLAY_LINE.exec(trimmed)
  if (!match) return null
  const inner = match[1].trim()
  if (inner.length === 0) return null
  const indent = line.slice(0, line.length - line.trimStart().length)
  return [`${indent}$$`, `${indent}${sanitizeMathInner(inner)}`, `${indent}$$`]
}

// Models also emit display math as a multi-line block: an opening `\[` line, one or
// more content lines, then a closing `\]` line. remark-math only understands `$$`,
// so those blocks are rewritten line by line (inner delimiters sanitized per line).
const DISPLAY_OPEN_LINE = /^\s*\\\[\s*$/
const DISPLAY_CLOSE_LINE = /^\s*\\\]\s*$/

export function normalizeInlineMath(text: string): string {
  if (!text.includes('$') && !text.includes('\\(') && !text.includes('\\[')) {
    return text
  }
  let fenceMarker: string | null = null
  let inDisplayBlock = false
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
      inDisplayBlock = false
      output.push(line)
      continue
    }
    if (inDisplayBlock) {
      // A blank line means the block never closed (truncated stream): close it and
      // let the remaining prose render normally instead of swallowing it as math.
      if (DISPLAY_CLOSE_LINE.test(line) || line.trim() === '') {
        output.push(`${line.slice(0, line.length - line.trimStart().length)}$$`)
        inDisplayBlock = false
        if (line.trim() === '') output.push(line)
        continue
      }
      output.push(sanitizeMathInner(line))
      continue
    }
    if (DISPLAY_OPEN_LINE.test(line)) {
      output.push(`${line.slice(0, line.length - line.trimStart().length)}$$`)
      inDisplayBlock = true
      continue
    }
    const display = displayMathLines(line)
    if (display) {
      output.push(...display)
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
