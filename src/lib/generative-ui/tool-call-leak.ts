const FENCE = /^\s{0,3}(`{3,}|~{3,})/

const TOOL_TAGS =
  'tool_call|tool_calls|tool_use|function_call|function_calls|function|invoke|bash|search|read_file|write_file|str_replace_editor|run_command|execute_command'

const BLOCK_PATTERN = new RegExp(
  `<(?:${TOOL_TAGS})(?:\\s+[^<>]*)?(?:/>|>[\\s\\S]*?</(?:${TOOL_TAGS})>)`,
  'gi',
)

const FUNCTION_EQUALS_PATTERN =
  /<function=[A-Za-z0-9_.:-]+(?:\s[^<>]*)?>[\s\S]*?<\/function>/gi

const SPECIAL_TOKEN_PATTERN = /<\|[A-Za-z0-9_:-]+\|>/g

const LEAK_SIGNAL =
  /<(?:tool_call|tool_calls|tool_use|function_call|function_calls|function=|invoke\b)|<\|[A-Za-z0-9_:-]+\|>/i

const INLINE_CODE = /`+[^`\n]*`+/g

const CODE_SENTINEL = '@@ZONA_INLINE_CODE_'

function maskInlineCode(text: string): { masked: string; spans: string[] } {
  const spans: string[] = []
  const masked = text.replace(INLINE_CODE, (match) => {
    const token = `${CODE_SENTINEL}${spans.length}@@`
    spans.push(match)
    return token
  })
  return { masked, spans }
}

function unmaskInlineCode(text: string, spans: string[]): string {
  return text.replace(
    new RegExp(`${CODE_SENTINEL}(\\d+)@@`, 'g'),
    (_match, index: string) => spans[Number(index)] ?? '',
  )
}

export function stripLeakedToolCallMarkup(text: string): string {
  if (!text || !LEAK_SIGNAL.test(text)) return text
  let fenceMarker: string | null = null
  const output: string[] = []
  let pending: string[] = []
  const flushPending = () => {
    if (pending.length === 0) return
    const chunk = pending.join('\n')
    pending = []
    const { masked, spans } = maskInlineCode(chunk)
    if (!LEAK_SIGNAL.test(masked)) {
      output.push(chunk)
      return
    }
    const stripped = masked
      .replace(BLOCK_PATTERN, '')
      .replace(FUNCTION_EQUALS_PATTERN, '')
      .replace(SPECIAL_TOKEN_PATTERN, '')
    output.push(unmaskInlineCode(stripped, spans))
  }
  for (const line of text.split('\n')) {
    if (fenceMarker) {
      output.push(line)
      if (line.trimStart().startsWith(fenceMarker)) fenceMarker = null
      continue
    }
    const opening = FENCE.exec(line)
    if (opening) {
      flushPending()
      fenceMarker = opening[1]
      output.push(line)
      continue
    }
    pending.push(line)
  }
  flushPending()
  return output.join('\n')
}
