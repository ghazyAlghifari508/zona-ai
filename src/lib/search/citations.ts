type HastNode = {
  type: string
  tagName?: string
  value?: string
  properties?: Record<string, unknown>
  children?: HastNode[]
}

const SKIP_TAGS = new Set([
  'code',
  'pre',
  'a',
  'script',
  'style',
  'svg',
  'math',
])

const CITATION_GROUP_RE = /\[(\d+(?:\s*,\s*\d+)*)\]/g

function hasSkippedClass(node: HastNode): boolean {
  const cls = node.properties?.className
  if (Array.isArray(cls)) {
    return cls.some((entry) => entry === 'katex' || entry === 'chat-code-block')
  }
  if (typeof cls === 'string') {
    return cls.includes('katex') || cls.includes('chat-code-block')
  }
  return false
}

function splitTextWithCitations(
  value: string,
  validNumbers: ReadonlySet<number>,
): HastNode[] | null {
  CITATION_GROUP_RE.lastIndex = 0
  let match = CITATION_GROUP_RE.exec(value)
  if (!match) return null

  const nodes: HastNode[] = []
  let cursor = 0
  let replacedAny = false

  while (match) {
    const rawNums = (match[1] ?? '')
      .split(',')
      .map((part) => Number(part.trim()))
      .filter((num) => Number.isInteger(num) && num >= 1)
    const matched = rawNums.filter((num) => validNumbers.has(num))

    if (matched.length === 0) {
      match = CITATION_GROUP_RE.exec(value)
      continue
    }

    replacedAny = true
    if (match.index > cursor) {
      nodes.push({ type: 'text', value: value.slice(cursor, match.index) })
    }

    const uniqueMatched = [...new Set(matched)]
    for (let i = 0; i < uniqueMatched.length; i++) {
      if (i > 0) {
        nodes.push({ type: 'text', value: ' ' })
      }
      nodes.push({
        type: 'element',
        tagName: 'zona-citation',
        properties: { 'data-cite-index': String(uniqueMatched[i]) },
        children: [{ type: 'text', value: `[${uniqueMatched[i]}]` }],
      })
    }

    cursor = match.index + match[0].length
    match = CITATION_GROUP_RE.exec(value)
  }

  if (!replacedAny) return null
  if (cursor < value.length) {
    nodes.push({ type: 'text', value: value.slice(cursor) })
  }
  return nodes
}

function transformChildren(
  node: HastNode,
  validNumbers: ReadonlySet<number>,
): void {
  if (!node.children || node.children.length === 0) return
  const nextChildren: HastNode[] = []

  for (const child of node.children) {
    if (child.type === 'text' && typeof child.value === 'string') {
      const replacement = splitTextWithCitations(child.value, validNumbers)
      if (replacement) {
        nextChildren.push(...replacement)
      } else {
        nextChildren.push(child)
      }
      continue
    }

    if (
      child.type === 'element' &&
      child.tagName &&
      !SKIP_TAGS.has(child.tagName) &&
      !hasSkippedClass(child)
    ) {
      transformChildren(child, validNumbers)
    }
    nextChildren.push(child)
  }

  node.children = nextChildren
}

export function createCitationRehypePlugin(
  validNumbers: ReadonlySet<number>,
): () => (tree: unknown) => void {
  return () => (tree: unknown) => {
    if (validNumbers.size === 0) return
    if (!tree || typeof tree !== 'object') return
    transformChildren(tree as HastNode, validNumbers)
  }
}

export function trimTrailingPartialCitation(text: string): string {
  return text.replace(/\[[\d,\s]*$/, '')
}
