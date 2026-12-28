import { z } from 'zod'
import {
  GENERATIVE_UI_LIMITS,
  type GenerativeUiSpec,
  validateGenerativeUiSpec,
} from './schema'
import { stripLeakedToolCallMarkup } from './tool-call-leak'
import {
  VISUALIZATION_LIMITS,
  type VisualizationSpec,
  validateVisualizationSpec,
} from './visual-schema'

export type ResponseTextPart = {
  kind: 'text'
  id: string
  text: string
}

export type ResponseUiPart = {
  kind: 'ui'
  id: string
  spec: GenerativeUiSpec
}

export type ResponseUiFallbackPart = {
  kind: 'ui-fallback'
  id: string
}

export type ResponseVisualPart = {
  kind: 'visual'
  id: string
  spec: VisualizationSpec
}

export type ResponseVisualFallbackPart = {
  kind: 'visual-fallback'
  id: string
}

export type ResponsePart =
  | ResponseTextPart
  | ResponseUiPart
  | ResponseUiFallbackPart
  | ResponseVisualPart
  | ResponseVisualFallbackPart

export type ParsedResponse = {
  parts: ResponsePart[]
  pending: boolean
  rejected: number
}

const ZONA_UI_INFO_STRING = 'zona-ui'
const ZONA_VISUAL_INFO_STRING = 'zona-visual'
const MAX_TEXT_PART_LENGTH = 500_000

const persistedPartSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('text'),
      id: z.string().min(1).max(64),
      text: z.string().max(MAX_TEXT_PART_LENGTH),
    })
    .strict(),
  z
    .object({
      kind: z.literal('ui'),
      id: z.string().min(1).max(64),
      spec: z.unknown(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('ui-fallback'),
      id: z.string().min(1).max(64),
    })
    .strict(),
  z
    .object({
      kind: z.literal('visual'),
      id: z.string().min(1).max(64),
      spec: z.unknown(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('visual-fallback'),
      id: z.string().min(1).max(64),
    })
    .strict(),
])

/**
 * Reads persisted parts, isolating bad ones: an invalid spec becomes its
 * fallback notice and a malformed or duplicate entry is dropped. Null when
 * nothing is usable, so the caller renders the plain message text instead.
 */
export function normalizeResponseParts(raw: unknown): ResponsePart[] | null {
  if (!Array.isArray(raw)) return null
  const parts: ResponsePart[] = []
  const seenIds = new Set<string>()
  let usable = 0
  for (const item of raw) {
    const parsed = persistedPartSchema.safeParse(item)
    if (!parsed.success || seenIds.has(parsed.data.id)) continue
    seenIds.add(parsed.data.id)
    usable += 1
    if (parsed.data.kind === 'text') {
      parts.push({ kind: 'text', id: parsed.data.id, text: parsed.data.text })
      continue
    }
    if (parsed.data.kind === 'ui-fallback') {
      parts.push({ kind: 'ui-fallback', id: parsed.data.id })
      continue
    }
    if (parsed.data.kind === 'visual-fallback') {
      parts.push({ kind: 'visual-fallback', id: parsed.data.id })
      continue
    }
    if (parsed.data.kind === 'visual') {
      const validated = validateVisualizationSpec(parsed.data.spec)
      if (validated.ok) {
        parts.push({
          kind: 'visual',
          id: parsed.data.id,
          spec: validated.spec,
        })
      } else {
        usable -= 1
        parts.push({ kind: 'visual-fallback', id: parsed.data.id })
      }
      continue
    }
    const validated = validateGenerativeUiSpec(parsed.data.spec)
    if (validated.ok) {
      parts.push({ kind: 'ui', id: parsed.data.id, spec: validated.spec })
    } else {
      usable -= 1
      parts.push({ kind: 'ui-fallback', id: parsed.data.id })
    }
  }
  return usable > 0 || raw.length === 0 ? parts : null
}

/** Whether an answer holds anything the reader has been shown. */
export function hasResponseOutput(response: {
  content?: string | null
  contentParts?: ResponsePart[]
}): boolean {
  return (
    Boolean(response.content?.trim()) ||
    Boolean(
      response.contentParts?.some(
        (part) => part.kind !== 'text' || part.text.trim().length > 0,
      ),
    )
  )
}

type FenceKind = 'ui' | 'visual'

function openingFenceKind(line: string): FenceKind | null {
  const match = /^\s{0,3}(`{3,})(.*)$/.exec(line)
  if (!match) return null
  const info = match[2].trim().toLowerCase()
  if (info === ZONA_UI_INFO_STRING) return 'ui'
  if (info === ZONA_VISUAL_INFO_STRING) return 'visual'
  return null
}

function isClosingFence(line: string): boolean {
  return /^\s{0,3}`{3,}\s*$/.test(line)
}

function isAnyOpeningFence(line: string): string | null {
  const match = /^\s{0,3}(`{3,}|~{3,})/.exec(line)
  return match ? match[1] : null
}

export function parseResponseParts(
  content: string,
  options: { streaming?: boolean } = {},
): ParsedResponse {
  const streaming = options.streaming ?? false
  const normalized = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  if (normalized.length === 0) {
    return { parts: [], pending: false, rejected: 0 }
  }

  const lines = normalized.split('\n')
  const parts: ResponsePart[] = []
  const usedUiIds = new Set<string>()
  const usedVisualIds = new Set<string>()
  let textLines: string[] = []
  let textCounter = 0
  let uiFallbackCounter = 0
  let visualFallbackCounter = 0
  let uiSpecCounter = 0
  let visualSpecCounter = 0
  let rejected = 0
  let pending = false
  let fenceKind: FenceKind | null = null
  let fenceOverflow = false
  let fenceLines: string[] = []
  let otherFenceMarker: string | null = null

  const flushText = () => {
    const text = stripLeakedToolCallMarkup(textLines.join('\n'))
    textLines = []
    if (text.trim().length === 0) return
    parts.push({ kind: 'text', id: `text-${textCounter}`, text })
    textCounter += 1
  }

  const pushUiFallback = () => {
    parts.push({
      kind: 'ui-fallback',
      id: `fallback-${uiFallbackCounter}`,
    })
    uiFallbackCounter += 1
    rejected += 1
  }

  const pushVisualFallback = () => {
    parts.push({
      kind: 'visual-fallback',
      id: `visual-fallback-${visualFallbackCounter}`,
    })
    visualFallbackCounter += 1
    rejected += 1
  }

  const closeFence = () => {
    const rawSpec = fenceLines.join('\n').trim()
    const kind = fenceKind
    const overflowed = fenceOverflow
    fenceLines = []
    fenceKind = null
    fenceOverflow = false
    if (!kind) return
    const maxBytes =
      kind === 'ui'
        ? GENERATIVE_UI_LIMITS.maxSpecBytes
        : VISUALIZATION_LIMITS.maxSpecBytes
    if (overflowed || rawSpec.length > maxBytes) {
      if (kind === 'ui') pushUiFallback()
      else pushVisualFallback()
      return
    }
    let decoded: unknown
    try {
      decoded = JSON.parse(rawSpec)
    } catch {
      if (kind === 'ui') pushUiFallback()
      else pushVisualFallback()
      return
    }
    if (kind === 'ui') {
      const validated = validateGenerativeUiSpec(decoded)
      if (!validated.ok) {
        pushUiFallback()
        return
      }
      if (
        uiSpecCounter >= GENERATIVE_UI_LIMITS.maxSpecsPerMessage ||
        usedUiIds.has(validated.spec.id)
      ) {
        pushUiFallback()
        return
      }
      usedUiIds.add(validated.spec.id)
      uiSpecCounter += 1
      parts.push({
        kind: 'ui',
        id: `ui-${validated.spec.id}`,
        spec: validated.spec,
      })
      return
    }
    const validated = validateVisualizationSpec(decoded)
    if (!validated.ok) {
      pushVisualFallback()
      return
    }
    if (
      visualSpecCounter >= VISUALIZATION_LIMITS.maxSpecsPerMessage ||
      usedVisualIds.has(validated.spec.id)
    ) {
      pushVisualFallback()
      return
    }
    usedVisualIds.add(validated.spec.id)
    visualSpecCounter += 1
    parts.push({
      kind: 'visual',
      id: `visual-${validated.spec.id}`,
      spec: validated.spec,
    })
  }

  for (const line of lines) {
    if (fenceKind) {
      if (isClosingFence(line)) {
        closeFence()
        continue
      }
      if (!fenceOverflow) {
        fenceLines.push(line)
        const limit =
          fenceKind === 'ui'
            ? GENERATIVE_UI_LIMITS.maxSpecBytes
            : VISUALIZATION_LIMITS.maxSpecBytes
        if (fenceLines.join('\n').length > limit) {
          fenceOverflow = true
          fenceLines = []
        }
      }
      continue
    }

    if (otherFenceMarker) {
      textLines.push(line)
      if (isClosingFence(line)) otherFenceMarker = null
      continue
    }

    const openingKind = openingFenceKind(line)
    if (openingKind) {
      flushText()
      fenceKind = openingKind
      fenceLines = []
      fenceOverflow = false
      continue
    }

    const openingFence = isAnyOpeningFence(line)
    if (openingFence) {
      otherFenceMarker = openingFence
      textLines.push(line)
      continue
    }

    textLines.push(line)
  }

  if (fenceKind) {
    if (streaming) {
      pending = true
    } else if (fenceKind === 'ui') {
      pushUiFallback()
    } else {
      pushVisualFallback()
    }
  }

  flushText()

  return { parts, pending, rejected }
}

export function hasRenderableResponseContent(
  content: string,
  streaming: boolean,
): boolean {
  return parseResponseParts(content, { streaming }).parts.length > 0
}

export function getResponseCopyText(content: string): string {
  if (!content.includes('```zona-ui') && !content.includes('```zona-visual')) {
    return content
  }
  const parsed = parseResponseParts(content)
  return parsed.parts
    .filter((part): part is ResponseTextPart => part.kind === 'text')
    .map((part) => part.text.trim())
    .filter((text) => text.length > 0)
    .join('\n\n')
}
