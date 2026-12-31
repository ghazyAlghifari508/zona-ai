export const PRD_MIME_TYPE = 'text/markdown' as const
export const PLAN_MAX_BYTES = 256 * 1024

export function detectCurrentSection(text: string): string | null {
  const headings = [...text.matchAll(/^#{1,3}[ \t]+(.+)$/gm)]
  const heading = headings.at(-1)?.[1]?.replace(/\s+/g, ' ').trim()
  return heading ? heading.slice(0, 64) : null
}

export function sanitizeFilename(raw: string): string {
  const withoutUnsafe = Array.from(raw)
    .filter((ch) => {
      const code = ch.charCodeAt(0)
      if (code <= 0x1f) return false
      return !'<>:"/\\|?*'.includes(ch)
    })
    .join('')
  return (
    withoutUnsafe
      .replace(/\.{2,}/g, '.')
      .replace(/\s+/g, '-')
      .replace(/-{2,}/g, '-')
      .replace(/^[-.]|[-.]$/g, '')
      .slice(0, 100) || 'Plan'
  )
}

export function generatePlanFilename(title: string): string {
  const words = title
    .replace(/^#+\s*/, '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 6)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join('-')
  return `Plan-${sanitizeFilename(words)}.md`
}

export function validatePlanContent(content: string): {
  valid: boolean
  issues: string[]
} {
  if (!content?.trim()) {
    return { valid: false, issues: ['empty-output'] }
  }
  if (Buffer.byteLength(content, 'utf8') > PLAN_MAX_BYTES) {
    return { valid: false, issues: ['oversized'] }
  }

  const titleMatch = /^#[ \t]+[^\r\n]+$/m.exec(content)
  if (!titleMatch) return { valid: false, issues: ['missing-title'] }

  const body = content.slice((titleMatch.index ?? 0) + titleMatch[0].length)
  if (body.replace(/\s/g, '').length < 80) {
    return { valid: false, issues: ['content-too-short'] }
  }

  return { valid: true, issues: [] }
}
