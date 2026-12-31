import { z } from 'zod'
import { ARTIFACT_TITLE_MAX_LENGTH } from '../utils/constants'
import { computeInitialPositions, deviceForDimensions } from './canvas-layout'
import {
  DESIGN_MAX_ARTIFACT_BYTES,
  DESIGN_MAX_CONCEPT_LENGTH,
  DESIGN_MAX_FRAME_HEIGHT,
  DESIGN_MAX_FRAME_NAME_LENGTH,
  DESIGN_MAX_FRAME_WIDTH,
  DESIGN_MAX_FRAMES,
  DESIGN_MIN_FRAME_HEIGHT,
  DESIGN_MIN_FRAME_WIDTH,
  DESIGN_PLATFORMS,
  type DesignCanvasDocument,
  designCanvasDocumentSchema,
  slugifyDesignFrameId,
} from './contracts'
import { finalizeFrameDocument } from './frame-document'
import { validateDesignFrameSet } from './html-safety'

export const DESIGN_BLOCK_OPEN = '<<<ZONALLM_DESIGN>>>'
export const DESIGN_BLOCK_CLOSE = '<<<ZONALLM_END_DESIGN>>>'
export const DESIGN_FRAME_CLOSE = '<<<ZONALLM_END_FRAME>>>'

const designHeaderSchema = z.object({
  title: z.string().trim().min(1).max(ARTIFACT_TITLE_MAX_LENGTH),
  platform: z.enum(DESIGN_PLATFORMS),
  concept: z.string().trim().min(1).max(DESIGN_MAX_CONCEPT_LENGTH).optional(),
})

const FRAME_OPEN_PATTERN = /<<<ZONALLM_FRAME\s+([^>\n]+?)>{2,3}/g

export function detectDesignFrameSection(partialText: string): string | null {
  let latest: string | null = null
  const pattern = /<<<ZONALLM_FRAME\s+([^>\n]+?)>{2,3}/g
  let match: RegExpExecArray | null = pattern.exec(partialText)
  while (match !== null) {
    const nameMatch = /\bname="([^"]+)"/.exec(match[1])
    if (nameMatch?.[1]?.trim()) {
      latest = nameMatch[1].trim().slice(0, 64)
    }
    match = pattern.exec(partialText)
  }
  return latest
}

function parseFrameAttributes(rawAttrs: string): Record<string, string> | null {
  const attrs: Record<string, string> = {}
  const pattern = /([a-zA-Z0-9_-]+)="([^"]*)"/g
  let consumed = ''
  let match: RegExpExecArray | null = pattern.exec(rawAttrs)
  while (match !== null) {
    attrs[match[1].toLowerCase()] = match[2]
    consumed += match[0]
    match = pattern.exec(rawAttrs)
  }
  const leftover = rawAttrs.replace(/([a-zA-Z0-9_-]+)="([^"]*)"/g, '').trim()
  if (leftover.length > 0 || consumed.length === 0) return null
  return attrs
}

function parseDimension(
  raw: string | undefined,
  min: number,
  max: number,
): number | null {
  if (!raw || !/^\d+$/.test(raw.trim())) return null
  const value = Number.parseInt(raw.trim(), 10)
  if (!Number.isSafeInteger(value) || value < min || value > max) return null
  return value
}

export type ParseDesignResult =
  | { ok: true; document: DesignCanvasDocument }
  | { ok: false; issues: string[] }

export function parseDesignCanvasPayload(rawText: string): ParseDesignResult {
  const trimmed = rawText.trim()
  if (!trimmed) {
    return { ok: false, issues: ['empty-design-output'] }
  }

  const openIndex = trimmed.indexOf(DESIGN_BLOCK_OPEN)
  const closeIndex = trimmed.lastIndexOf(DESIGN_BLOCK_CLOSE)
  if (openIndex < 0 || closeIndex < 0 || closeIndex <= openIndex) {
    return { ok: false, issues: ['missing-design-envelope'] }
  }
  if (trimmed.slice(0, openIndex).trim().length > 0) {
    return { ok: false, issues: ['unexpected-design-preamble'] }
  }
  if (trimmed.slice(closeIndex + DESIGN_BLOCK_CLOSE.length).trim().length > 0) {
    return { ok: false, issues: ['unexpected-design-trailing'] }
  }

  const inner = trimmed
    .slice(openIndex + DESIGN_BLOCK_OPEN.length, closeIndex)
    .trim()
  FRAME_OPEN_PATTERN.lastIndex = 0
  const firstFrame = FRAME_OPEN_PATTERN.exec(inner)
  if (!firstFrame) {
    return { ok: false, issues: ['missing-design-frames'] }
  }

  const headerRaw = inner.slice(0, firstFrame.index).trim()
  let headerJson: unknown
  try {
    headerJson = JSON.parse(headerRaw)
  } catch {
    return { ok: false, issues: ['invalid-design-header-json'] }
  }
  const parsedHeader = designHeaderSchema.safeParse(headerJson)
  if (!parsedHeader.success) {
    return {
      ok: false,
      issues: parsedHeader.error.issues.map(
        (issue) => `header.${issue.path.join('.') || 'root'}:${issue.message}`,
      ),
    }
  }

  const rawFrames: Array<{
    id: string
    name: string
    width: number
    height: number
    html: string
  }> = []
  const issues: string[] = []
  let cursor = firstFrame.index

  while (cursor < inner.length) {
    const rest = inner.slice(cursor)
    if (!rest.trim()) break
    FRAME_OPEN_PATTERN.lastIndex = 0
    const openMatch = FRAME_OPEN_PATTERN.exec(rest)
    if (
      !openMatch ||
      (openMatch.index > 0 && rest.slice(0, openMatch.index).trim().length > 0)
    ) {
      issues.push('unexpected-content-between-frames')
      break
    }
    const attrs = parseFrameAttributes(openMatch[1])
    if (!attrs) {
      issues.push('invalid-frame-attributes')
      break
    }
    const rawId = attrs.id?.trim() ?? ''
    const rawName = attrs.name?.trim() ?? ''
    const id = slugifyDesignFrameId(rawId)
    const width = parseDimension(
      attrs.width,
      DESIGN_MIN_FRAME_WIDTH,
      DESIGN_MAX_FRAME_WIDTH,
    )
    const height = parseDimension(
      attrs.height,
      DESIGN_MIN_FRAME_HEIGHT,
      DESIGN_MAX_FRAME_HEIGHT,
    )
    if (!rawId || id !== rawId.toLowerCase()) {
      issues.push(`invalid-frame-id:${rawId || 'empty'}`)
    }
    if (!rawName || rawName.length > DESIGN_MAX_FRAME_NAME_LENGTH) {
      issues.push(`invalid-frame-name:${id}`)
    }
    if (width === null) {
      issues.push(`invalid-frame-width:${id}`)
    }
    if (height === null) {
      issues.push(`invalid-frame-height:${id}`)
    }

    const bodyStart = cursor + openMatch.index + openMatch[0].length
    const closeFrameIndex = inner.indexOf(DESIGN_FRAME_CLOSE, bodyStart)
    if (closeFrameIndex < 0) {
      issues.push(`unclosed-frame:${id}`)
      break
    }
    const nestedOpen = inner
      .slice(bodyStart, closeFrameIndex)
      .indexOf('<<<ZONALLM_FRAME')
    if (nestedOpen >= 0) {
      issues.push(`nested-frame-marker:${id}`)
      break
    }
    const html = finalizeFrameDocument(inner.slice(bodyStart, closeFrameIndex))
    if (width !== null && height !== null && rawName) {
      rawFrames.push({ id, name: rawName, width, height, html })
    }
    cursor = closeFrameIndex + DESIGN_FRAME_CLOSE.length
  }

  if (issues.length > 0) {
    return { ok: false, issues: issues.slice(0, 12) }
  }
  if (rawFrames.length === 0) {
    return { ok: false, issues: ['missing-design-frames'] }
  }
  if (rawFrames.length > DESIGN_MAX_FRAMES) {
    return { ok: false, issues: ['too-many-frames'] }
  }

  const safetyResult = validateDesignFrameSet(rawFrames)
  if (!safetyResult.ok) {
    return { ok: false, issues: safetyResult.issues }
  }

  const positions = computeInitialPositions(rawFrames)
  const candidate: DesignCanvasDocument = {
    schemaVersion: 1,
    kind: 'design-canvas',
    title: parsedHeader.data.title,
    ...(parsedHeader.data.concept
      ? { concept: parsedHeader.data.concept }
      : {}),
    platform: parsedHeader.data.platform,
    frames: rawFrames.map((frame) => ({
      id: frame.id,
      name: frame.name,
      width: frame.width,
      height: frame.height,
      html: frame.html,
      position: positions.get(frame.id) ?? { x: 80, y: 80 },
      device: deviceForDimensions(frame.width, frame.height),
    })),
  }

  const validated = designCanvasDocumentSchema.safeParse(candidate)
  if (!validated.success) {
    return {
      ok: false,
      issues: validated.error.issues.map(
        (issue) => `${issue.path.join('.')}:${issue.message}`,
      ),
    }
  }

  const serializedBytes = new TextEncoder().encode(
    JSON.stringify(validated.data),
  ).byteLength
  if (serializedBytes > DESIGN_MAX_ARTIFACT_BYTES) {
    return { ok: false, issues: ['artifact-oversized'] }
  }

  return { ok: true, document: validated.data }
}

export function validateDesignCanvasPayload(rawText: string): {
  valid: boolean
  issues: string[]
} {
  const result = parseDesignCanvasPayload(rawText)
  return result.ok
    ? { valid: true, issues: [] }
    : { valid: false, issues: result.issues }
}
