import { z } from 'zod'
import {
  GENERATIVE_UI_LIMITS,
  type GenerativeUiSpec,
  validateGenerativeUiSpec,
} from './schema'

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

export type ResponsePart =
  | ResponseTextPart
  | ResponseUiPart
  | ResponseUiFallbackPart

export type ParsedResponse = {
  parts: ResponsePart[]
  pending: boolean
  rejected: number
}

const ZONA_UI_INFO_STRING = 'zona-ui'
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
])

export function normalizeResponseParts(raw: unknown): ResponsePart[] | null {
  if (!Array.isArray(raw)) return null
  const parts: ResponsePart[] = []
  const seenIds = new Set<string>()
  for (const item of raw) {
    const parsed = persistedPartSchema.safeParse(item)
    if (!parsed.success) return null
    if (seenIds.has(parsed.data.id)) return null
    seenIds.add(parsed.data.id)
    if (parsed.data.kind === 'text') {
      parts.push({ kind: 'text', id: parsed.data.id, text: parsed.data.text })
      continue
    }
    if (parsed.data.kind === 'ui-fallback') {
      parts.push({ kind: 'ui-fallback', id: parsed.data.id })
      continue
    }
    const validated = validateGenerativeUiSpec(parsed.data.spec)
    if (!validated.ok) return null
    parts.push({ kind: 'ui', id: parsed.data.id, spec: validated.spec })
  }
  return parts
}

function isZonaUiOpening(line: string): boolean {
  const match = /^\s{0,3}(`{3,})(.*)$/.exec(line)
  if (!match) return false
  return (
    match[1].startsWith('`') &&
    match[2].trim().toLowerCase() === ZONA_UI_INFO_STRING
  )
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
  const usedSpecIds = new Set<string>()
  let textLines: string[] = []
  let textCounter = 0
  let fallbackCounter = 0
  let specCounter = 0
  let rejected = 0
  let pending = false
  let inZonaUi = false
  let zonaOverflow = false
  let zonaLines: string[] = []
  let otherFenceMarker: string | null = null

  const flushText = () => {
    const text = textLines.join('\n')
    textLines = []
    if (text.trim().length === 0) return
    parts.push({ kind: 'text', id: `text-${textCounter}`, text })
    textCounter += 1
  }

  const pushFallback = () => {
    parts.push({ kind: 'ui-fallback', id: `fallback-${fallbackCounter}` })
    fallbackCounter += 1
    rejected += 1
  }

  const closeZonaUi = () => {
    const rawSpec = zonaLines.join('\n').trim()
    zonaLines = []
    inZonaUi = false
    const overflowed = zonaOverflow
    zonaOverflow = false
    if (overflowed || rawSpec.length > GENERATIVE_UI_LIMITS.maxSpecBytes) {
      pushFallback()
      return
    }
    let decoded: unknown
    try {
      decoded = JSON.parse(rawSpec)
    } catch {
      pushFallback()
      return
    }
    const validated = validateGenerativeUiSpec(decoded)
    if (!validated.ok) {
      pushFallback()
      return
    }
    if (
      specCounter >= GENERATIVE_UI_LIMITS.maxSpecsPerMessage ||
      usedSpecIds.has(validated.spec.id)
    ) {
      pushFallback()
      return
    }
    usedSpecIds.add(validated.spec.id)
    specCounter += 1
    parts.push({
      kind: 'ui',
      id: `ui-${validated.spec.id}`,
      spec: validated.spec,
    })
  }

  for (const line of lines) {
    if (inZonaUi) {
      if (isClosingFence(line)) {
        closeZonaUi()
        continue
      }
      if (!zonaOverflow) {
        zonaLines.push(line)
        if (zonaLines.join('\n').length > GENERATIVE_UI_LIMITS.maxSpecBytes) {
          zonaOverflow = true
          zonaLines = []
        }
      }
      continue
    }

    if (otherFenceMarker) {
      textLines.push(line)
      if (isClosingFence(line)) otherFenceMarker = null
      continue
    }

    if (isZonaUiOpening(line)) {
      flushText()
      inZonaUi = true
      zonaLines = []
      zonaOverflow = false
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

  if (inZonaUi) {
    if (streaming) {
      pending = true
    } else {
      pushFallback()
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
  if (!content.includes('```zona-ui')) return content
  const parsed = parseResponseParts(content)
  return parsed.parts
    .filter((part): part is ResponseTextPart => part.kind === 'text')
    .map((part) => part.text.trim())
    .filter((text) => text.length > 0)
    .join('\n\n')
}
