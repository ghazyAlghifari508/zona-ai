import type { ResponsePart, ResponseTextPart } from './parts'
import { GENERATIVE_UI_LIMITS, type GenerativeUiSpec } from './schema'
import { VISUALIZATION_LIMITS, type VisualizationSpec } from './visual-schema'

function countParts(parts: ResponsePart[], kind: ResponsePart['kind']): number {
  return parts.filter((part) => part.kind === kind).length
}

export function appendTextPart(
  parts: ResponsePart[],
  text: string,
): ResponsePart[] {
  if (text.length === 0) return parts
  const last = parts.at(-1)
  if (last?.kind === 'text') {
    const merged: ResponseTextPart = { ...last, text: last.text + text }
    return [...parts.slice(0, -1), merged]
  }
  return [
    ...parts,
    { kind: 'text', id: `text-${countParts(parts, 'text')}`, text },
  ]
}

export function appendUiSpecPart(
  parts: ResponsePart[],
  spec: GenerativeUiSpec,
): ResponsePart[] {
  if (countParts(parts, 'ui') >= GENERATIVE_UI_LIMITS.maxSpecsPerMessage) {
    return parts
  }
  if (parts.some((part) => part.kind === 'ui' && part.spec.id === spec.id)) {
    return parts
  }
  return [...parts, { kind: 'ui', id: `ui-${spec.id}`, spec }]
}

export function appendFallbackPart(parts: ResponsePart[]): ResponsePart[] {
  if (parts.at(-1)?.kind === 'ui-fallback') return parts
  return [
    ...parts,
    {
      kind: 'ui-fallback',
      id: `fallback-${countParts(parts, 'ui-fallback')}`,
    },
  ]
}

export function appendVisualSpecPart(
  parts: ResponsePart[],
  spec: VisualizationSpec,
): ResponsePart[] {
  if (countParts(parts, 'visual') >= VISUALIZATION_LIMITS.maxSpecsPerMessage) {
    return parts
  }
  if (
    parts.some((part) => part.kind === 'visual' && part.spec.id === spec.id)
  ) {
    return parts
  }
  return [...parts, { kind: 'visual', id: `visual-${spec.id}`, spec }]
}

export function appendVisualFallbackPart(
  parts: ResponsePart[],
): ResponsePart[] {
  if (parts.at(-1)?.kind === 'visual-fallback') return parts
  return [
    ...parts,
    {
      kind: 'visual-fallback',
      id: `visual-fallback-${countParts(parts, 'visual-fallback')}`,
    },
  ]
}

export function responseTextFromParts(parts: ResponsePart[]): string {
  return parts
    .filter((part): part is ResponseTextPart => part.kind === 'text')
    .map((part) => part.text)
    .join('')
}

export function hasUiResponsePart(parts: ResponsePart[]): boolean {
  return parts.some((part) => part.kind === 'ui')
}

export function hasVisualResponsePart(parts: ResponsePart[]): boolean {
  return parts.some((part) => part.kind === 'visual')
}
