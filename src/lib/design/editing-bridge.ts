import {
  type DefaultTreeAdapterTypes,
  defaultTreeAdapter,
  parse,
  parseFragment,
  serialize,
} from 'parse5'
import { z } from 'zod'
import { DESIGN_EDIT_BRIDGE_SCRIPT } from './bridge-script'
import { FRAME_DISPLAY_CSP, prependFrameHead } from './frame-document'
import { validateDesignFrameHtml } from './html-safety'
import { sha256Base64 } from './sha256'

const EDIT_TAGS = new Set([
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'span',
  'a',
  'button',
  'label',
  'li',
  'strong',
  'em',
  'small',
  'b',
  'i',
  'td',
  'th',
  'figcaption',
])
const EDIT_ATTRIBUTE = 'data-zona-edit-element'
export const EDIT_CHANNEL_META = 'zona-edit-channel'

export const DESIGN_BRIDGE_INIT = 'design-text-init'

export function textTargets(html: string) {
  const root = parse(html, { sourceCodeLocationInfo: true })
  const targets: { id: string; start: number; end: number; tagEnd: number }[] =
    []
  function walk(node: DefaultTreeAdapterTypes.Node) {
    if (
      'tagName' in node &&
      EDIT_TAGS.has(node.tagName) &&
      node.namespaceURI === 'http://www.w3.org/1999/xhtml'
    ) {
      const location = node.sourceCodeLocation
      const child = node.childNodes[0]
      if (
        location?.startTag &&
        location.endTag &&
        node.childNodes.length === 1 &&
        child &&
        'value' in child &&
        child.sourceCodeLocation &&
        child.value.trim()
      ) {
        targets.push({
          id: String(location.startOffset),
          start: child.sourceCodeLocation.startOffset,
          end: child.sourceCodeLocation.endOffset,
          tagEnd: location.startTag.endOffset - 1,
        })
      }
    }
    if ('childNodes' in node) node.childNodes.forEach(walk)
  }
  walk(root)
  return targets
}

export function applyInlineText(
  html: string,
  elementId: string,
  text: string,
): string {
  if (text.length > 12_000) throw new Error('Text exceeds the editing limit.')
  const target = textTargets(html).find((item) => item.id === elementId)
  if (!target) throw new Error('Text element is no longer available.')
  const escaped = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
  const next = html.slice(0, target.start) + escaped + html.slice(target.end)
  const result = validateDesignFrameHtml(next)
  if (!result.ok) throw new Error(result.error)
  return next
}

export const DESIGN_BRIDGE_HASH = `sha256-${sha256Base64(DESIGN_EDIT_BRIDGE_SCRIPT)}`

export function prepareEditableFrame(html: string, channel: string): string {
  if (
    !validateDesignFrameHtml(html).ok ||
    /data-zona-edit-element|zona-edit-channel|data-zonallm-frame-chrome/i.test(
      html,
    )
  )
    throw new Error('Design source cannot be edited safely.')
  const root = parse(html, { sourceCodeLocationInfo: true })
  const ids = new Set(textTargets(html).map((target) => target.id))
  const htmlElement = root.childNodes.find(
    (node): node is DefaultTreeAdapterTypes.Element =>
      'tagName' in node && node.tagName === 'html',
  )
  const head = htmlElement?.childNodes.find(
    (node): node is DefaultTreeAdapterTypes.Element =>
      'tagName' in node && node.tagName === 'head',
  )
  const body = htmlElement?.childNodes.find(
    (node): node is DefaultTreeAdapterTypes.Element =>
      'tagName' in node && node.tagName === 'body',
  )
  if (!head || !body || !z.string().uuid().safeParse(channel).success)
    throw new Error('Invalid editing document.')
  function mark(node: DefaultTreeAdapterTypes.Node) {
    if ('tagName' in node) {
      if (
        node.tagName === 'script' ||
        node.tagName === 'iframe' ||
        node.tagName === 'base' ||
        node.attrs.some(
          (attr) => attr.name.startsWith('on') || attr.name === 'http-equiv',
        )
      )
        throw new Error('Unsafe editing document.')
      const id = String(node.sourceCodeLocation?.startOffset)
      if (ids.has(id)) {
        node.attrs.push({ name: EDIT_ATTRIBUTE, value: id })
        ids.delete(id)
      }
    }
    if ('childNodes' in node) node.childNodes.forEach(mark)
  }
  mark(root)
  const csp = FRAME_DISPLAY_CSP.replace(
    "script-src 'none'",
    `script-src '${DESIGN_BRIDGE_HASH}'`,
  )
  prependFrameHead(
    head,
    `<meta http-equiv="Content-Security-Policy" content="${csp}"><meta name="${EDIT_CHANNEL_META}" content="${channel}"><style>html,body{min-height:100%;scrollbar-width:none}::-webkit-scrollbar{display:none}</style>`,
  )
  const trusted = parseFragment(`<script>${DESIGN_EDIT_BRIDGE_SCRIPT}</script>`)
    .childNodes[0]
  defaultTreeAdapter.detachNode(trusted)
  defaultTreeAdapter.appendChild(body, trusted)
  return serialize(root)
}

export function initBridgeMessage(channel: string) {
  return { type: DESIGN_BRIDGE_INIT, channel }
}

const portRequestSchema = z.strictObject({
  type: z.literal('design-text-request'),
  channel: z.string().min(1).max(128),
})

// The opaque-origin frame cannot read its parent, so it asks for a port. Only the
// document we rendered for that channel, at its own opaque origin, may get one.
export function readPortRequest(
  event: MessageEvent,
  channel: string,
): MessageEvent | null {
  if (event.origin !== 'null') return null
  const result = portRequestSchema.safeParse(event.data)
  return result.success && result.data.channel === channel ? event : null
}

const bridgeMessageSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('design-text-ready') }),
  z.strictObject({ type: z.literal('design-text-select') }),
  z.strictObject({
    type: z.literal('design-text-edit'),
    elementId: z.string().regex(/^\d{1,6}$/),
    text: z.string().max(12000),
  }),
])

// Messages arriving over a transferred MessagePort carry an empty origin and no
// source window; only a port handed to the sandboxed frame can reach this listener.
export function readBridgeMessage(event: MessageEvent) {
  if (event.origin !== '') return null
  const result = bridgeMessageSchema.safeParse(event.data)
  return result.success ? result.data : null
}
