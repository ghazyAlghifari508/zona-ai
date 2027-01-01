import {
  DESIGN_MAX_FRAMES,
  DESIGN_MAX_HTML_BYTES_PER_FRAME,
  DESIGN_MAX_INLINE_DATA_URL_BYTES,
  DESIGN_MAX_TOTAL_HTML_BYTES,
} from './contracts'

export type DesignHtmlValidationResult =
  | { ok: true; html: string }
  | { ok: false; error: string; issues: string[] }

type ParsedAttribute = {
  lowerName: string
  value: string
}

type ParsedElement = {
  tag: string
  attributes: ParsedAttribute[]
}

type ParsedStructure = {
  elements: ParsedElement[]
  styleBlocks: string[]
  maxDepth: number
  textLength: number
  malformed: boolean
}

const VOID_TAGS: ReadonlySet<string> = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
])

const RAW_TEXT_TAGS: ReadonlySet<string> = new Set(['script', 'style'])

const BLOCK_TAGS: ReadonlySet<string> = new Set([
  'address',
  'article',
  'aside',
  'blockquote',
  'details',
  'div',
  'dl',
  'fieldset',
  'figcaption',
  'figure',
  'footer',
  'form',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hr',
  'main',
  'menu',
  'nav',
  'ol',
  'p',
  'pre',
  'section',
  'table',
  'ul',
])

const ALLOWED_TAGS: ReadonlySet<string> = new Set([
  'html',
  'head',
  'body',
  'title',
  'meta',
  'style',
  'div',
  'section',
  'article',
  'aside',
  'header',
  'footer',
  'main',
  'nav',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'span',
  'a',
  'ul',
  'ol',
  'li',
  'dl',
  'dt',
  'dd',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'caption',
  'colgroup',
  'col',
  'form',
  'label',
  'input',
  'textarea',
  'select',
  'option',
  'optgroup',
  'button',
  'img',
  'figure',
  'figcaption',
  'blockquote',
  'hr',
  'br',
  'strong',
  'em',
  'b',
  'i',
  'u',
  'small',
  'code',
  'pre',
  'time',
  'details',
  'summary',
  'fieldset',
  'legend',
  'progress',
  'meter',
  'svg',
  'g',
  'path',
  'circle',
  'rect',
  'line',
  'polyline',
  'polygon',
  'ellipse',
  'defs',
  'lineargradient',
  'radialgradient',
  'stop',
  'clippath',
  'text',
  'tspan',
])

const FORBIDDEN_ATTRIBUTES: ReadonlySet<string> = new Set([
  'srcdoc',
  'formaction',
  'ping',
  'target',
  'download',
  'http-equiv',
  'integrity',
  'crossorigin',
  'poster',
  'srcset',
  'manifest',
  'nonce',
  'xlink:href',
  'enctype',
  'method',
  'autofocus',
])

const GLOBAL_ATTRIBUTES: ReadonlySet<string> = new Set([
  'class',
  'id',
  'style',
  'title',
  'role',
  'lang',
  'dir',
  'hidden',
  'tabindex',
  'inputmode',
  'enterkeyhint',
  'autocapitalize',
  'autocorrect',
  'spellcheck',
  'translate',
  'width',
  'height',
  'align',
  'colspan',
  'rowspan',
  'scope',
  'fill',
  'stroke',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-dasharray',
  'stroke-dashoffset',
  'opacity',
  'stroke-opacity',
  'fill-opacity',
  'fill-rule',
  'clip-rule',
  'clip-path',
  'transform',
  'viewbox',
  'preserveaspectratio',
  'd',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'x',
  'y',
  'x1',
  'x2',
  'y1',
  'y2',
  'points',
  'text-anchor',
  'dominant-baseline',
  'font-family',
  'font-size',
  'font-weight',
  'letter-spacing',
  'xmlns',
])

const TAG_ATTRIBUTES: Readonly<Record<string, ReadonlySet<string>>> = {
  a: new Set(['href']),
  img: new Set(['src', 'alt', 'loading', 'decoding']),
  input: new Set([
    'type',
    'name',
    'value',
    'placeholder',
    'disabled',
    'checked',
    'readonly',
    'required',
    'min',
    'max',
    'step',
    'autocomplete',
    'minlength',
    'maxlength',
    'accept',
    'multiple',
    'pattern',
    'size',
  ]),
  button: new Set(['type', 'name', 'value', 'disabled']),
  form: new Set(['name', 'action', 'autocomplete']),
  label: new Set(['for']),
  textarea: new Set([
    'name',
    'rows',
    'cols',
    'placeholder',
    'disabled',
    'readonly',
    'maxlength',
  ]),
  select: new Set(['name', 'disabled', 'multiple', 'required']),
  option: new Set(['value', 'selected', 'disabled']),
  optgroup: new Set(['label', 'disabled']),
  meta: new Set(['charset', 'name', 'content']),
  time: new Set(['datetime']),
  details: new Set(['open']),
  progress: new Set(['value', 'max']),
  meter: new Set(['value', 'min', 'max', 'low', 'high', 'optimum']),
  style: new Set(['media']),
  svg: new Set(['xmlns']),
  stop: new Set(['offset', 'stop-color', 'stop-opacity']),
  lineargradient: new Set(['gradientunits', 'x1', 'x2', 'y1', 'y2']),
  radialgradient: new Set(['gradientunits', 'cx', 'cy', 'r', 'fx', 'fy']),
}

const ALLOWED_INPUT_TYPES: ReadonlySet<string> = new Set([
  'text',
  'email',
  'password',
  'number',
  'tel',
  'search',
  'checkbox',
  'radio',
  'date',
  'time',
  'url',
  'range',
  'color',
])

const SAFE_DATA_IMAGE =
  /^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/=\s]+$/i
const SAFE_META_NAMES = /^(?:viewport|description|theme-color)$/i
const MAX_ELEMENTS = 2_500
const MAX_DEPTH = 40
const MAX_TEXT_LENGTH = 60_000
const MAX_CSS_LENGTH = 80_000
const MAX_ATTRIBUTES_PER_ELEMENT = 64
const MAX_ATTRIBUTE_VALUE_LENGTH = 24_000
const encoder = new TextEncoder()

function startTagCloses(openTag: string, nextTag: string): boolean {
  switch (openTag) {
    case 'li':
      return nextTag === 'li'
    case 'dt':
    case 'dd':
      return nextTag === 'dt' || nextTag === 'dd'
    case 'p':
      return BLOCK_TAGS.has(nextTag)
    case 'option':
      return nextTag === 'option' || nextTag === 'optgroup'
    case 'optgroup':
      return nextTag === 'optgroup'
    case 'thead':
    case 'tbody':
      return nextTag === 'tbody' || nextTag === 'tfoot'
    case 'tr':
      return nextTag === 'tr'
    case 'td':
    case 'th':
      return nextTag === 'td' || nextTag === 'th' || nextTag === 'tr'
    default:
      return false
  }
}

function parseAttributes(
  html: string,
  from: number,
  contentEnd: number,
): { attributes: ParsedAttribute[]; malformed: boolean } {
  const attributes: ParsedAttribute[] = []
  let pos = from
  let malformed = false
  while (pos < contentEnd) {
    while (pos < contentEnd && /\s/.test(html[pos])) pos += 1
    if (pos >= contentEnd) break
    if (html[pos] === '/') {
      pos += 1
      continue
    }
    const start = pos
    while (pos < contentEnd && !/[\s=/>]/.test(html[pos])) pos += 1
    if (pos === start) {
      malformed = true
      pos += 1
      continue
    }
    const lowerName = html.slice(start, pos).toLowerCase()
    while (pos < contentEnd && /\s/.test(html[pos])) pos += 1
    let value = ''
    if (html[pos] === '=') {
      pos += 1
      while (pos < contentEnd && /\s/.test(html[pos])) pos += 1
      const quote = html[pos]
      if (quote === '"' || quote === "'") {
        pos += 1
        const valueStart = pos
        while (pos < contentEnd && html[pos] !== quote) pos += 1
        if (pos >= contentEnd) {
          malformed = true
          value = html.slice(valueStart, contentEnd)
        } else {
          value = html.slice(valueStart, pos)
          pos += 1
        }
      } else {
        const valueStart = pos
        while (pos < contentEnd && !/[\s>]/.test(html[pos])) pos += 1
        value = html.slice(valueStart, pos)
      }
    }
    attributes.push({ lowerName, value })
  }
  return { attributes, malformed }
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
      const code = Number.parseInt(hex, 16)
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : ''
    })
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const code = Number.parseInt(dec, 10)
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : ''
    })
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
}

function inspectStructure(html: string): ParsedStructure {
  const stack: string[] = []
  const elements: ParsedElement[] = []
  const styleBlocks: string[] = []
  let maxDepth = 0
  let textLength = 0
  let malformed = false
  let index = 0

  while (index < html.length) {
    if (html.startsWith('<!--', index)) {
      const close = html.indexOf('-->', index + 4)
      if (close === -1) {
        malformed = true
        break
      }
      index = close + 3
      continue
    }
    if (html.startsWith('<!', index)) {
      const close = html.indexOf('>', index + 2)
      if (close === -1) {
        malformed = true
        break
      }
      index = close + 1
      continue
    }
    if (html.startsWith('</', index)) {
      const close = html.indexOf('>', index + 2)
      if (close === -1) {
        malformed = true
        break
      }
      const tag = html
        .slice(index + 2, close)
        .trim()
        .split(/\s+/)[0]
        .toLowerCase()
      const matchIndex = stack.lastIndexOf(tag)
      if (matchIndex >= 0) {
        stack.length = matchIndex
      }
      index = close + 1
      continue
    }
    if (html[index] === '<' && /[A-Za-z]/.test(html[index + 1] ?? '')) {
      let cursor = index + 1
      while (cursor < html.length && /[A-Za-z0-9:-]/.test(html[cursor])) {
        cursor += 1
      }
      const tag = html.slice(index + 1, cursor).toLowerCase()
      while (stack.length > 0 && startTagCloses(stack[stack.length - 1], tag)) {
        stack.pop()
      }
      let closeBracket = cursor
      let quote: string | null = null
      while (closeBracket < html.length) {
        const char = html[closeBracket]
        if (quote) {
          if (char === quote) quote = null
        } else if (char === '"' || char === "'") {
          quote = char
        } else if (char === '>') {
          break
        }
        closeBracket += 1
      }
      if (closeBracket >= html.length) {
        malformed = true
        break
      }
      const headBeforeBracket = html.slice(cursor, closeBracket)
      const selfClosing = /\/\s*$/.test(headBeforeBracket)
      const attrsEnd = selfClosing
        ? cursor + headBeforeBracket.lastIndexOf('/')
        : closeBracket
      const parsedAttrs = parseAttributes(html, cursor, attrsEnd)
      if (parsedAttrs.malformed) malformed = true
      elements.push({ tag, attributes: parsedAttrs.attributes })
      index = closeBracket + 1
      if (selfClosing || VOID_TAGS.has(tag)) continue
      if (RAW_TEXT_TAGS.has(tag)) {
        const closePattern = new RegExp(`</${tag}\\s*>`, 'i')
        const match = closePattern.exec(html.slice(index))
        if (!match) {
          malformed = true
          break
        }
        if (tag === 'style') {
          styleBlocks.push(html.slice(index, index + match.index))
        }
        index += match.index + match[0].length
        continue
      }
      stack.push(tag)
      maxDepth = Math.max(maxDepth, stack.length)
      continue
    }
    const nextTag = html.indexOf('<', index)
    const textEnd = nextTag === -1 ? html.length : nextTag
    const parentTag = stack[stack.length - 1]
    if (
      parentTag !== 'style' &&
      parentTag !== 'script' &&
      parentTag !== 'title'
    ) {
      const decoded = decodeHtmlEntities(html.slice(index, textEnd))
      textLength += decoded.replace(/\s+/g, ' ').trim().length
    }
    index = textEnd === index ? index + 1 : textEnd
  }

  return { elements, styleBlocks, maxDepth, textLength, malformed }
}

function isAllowedAttribute(tag: string, name: string): boolean {
  if (FORBIDDEN_ATTRIBUTES.has(name)) return false
  if (name.startsWith('on')) return false
  if (name === 'data-zona-edit-element' || name === 'data-zonallm-frame-chrome')
    return false
  if (name.startsWith('data-') || name.startsWith('aria-')) return true
  if (GLOBAL_ATTRIBUTES.has(name)) return true
  return TAG_ATTRIBUTES[tag]?.has(name) ?? false
}

function isSafeDataImageUrl(value: string): boolean {
  if (!SAFE_DATA_IMAGE.test(value)) return false
  return encoder.encode(value).byteLength <= DESIGN_MAX_INLINE_DATA_URL_BYTES
}

function decodeCssEscapes(css: string): string {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\\([0-9a-fA-F]{1,6})\s?/g, (_, hex: string) => {
      const code = Number.parseInt(hex, 16)
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : ''
    })
    .replace(/\\([^\r\n])/g, '$1')
}

function unsafeCssReason(css: string): string | null {
  const unescaped = decodeCssEscapes(css)
  const normalized = unescaped.toLowerCase()
  if (normalized.includes('@import')) return 'CSS @import is not allowed.'
  if (/(?:^|[\s:;,(])expression\s*\(/.test(normalized))
    return 'CSS expression() is not allowed.'
  if (normalized.includes('javascript:'))
    return 'Executable CSS URLs are not allowed.'
  if (normalized.includes('vbscript:'))
    return 'Executable CSS URLs are not allowed.'
  if (/(?:^|[;\s{])behavior\s*:/.test(normalized))
    return 'CSS behavior is not allowed.'
  if (normalized.includes('-moz-binding'))
    return 'CSS bindings are not allowed.'
  if (normalized.includes('@font-face'))
    return 'External font faces are not allowed.'
  if (normalized.includes('image-set(') || normalized.includes('cross-fade(')) {
    return 'Unsupported CSS image functions are not allowed.'
  }
  const urlPattern = /url\s*\(\s*(['"]?)([\s\S]*?)\1\s*\)/gi
  const strippedUrls = unescaped.replace(
    urlPattern,
    (_full, _quote, raw: string) => {
      const rawValue = raw.trim()
      if (!rawValue.startsWith('#') && !isSafeDataImageUrl(rawValue)) {
        return '__ZONALLM_UNSAFE_URL__'
      }
      return ''
    },
  )
  if (strippedUrls.includes('__ZONALLM_UNSAFE_URL__')) {
    return 'External or oversized CSS url() resources are not allowed.'
  }
  if (/url\s*\(/i.test(strippedUrls)) {
    return 'Malformed CSS url() is not allowed.'
  }
  return null
}

function attributeIssue(tag: string, attr: ParsedAttribute): string | null {
  const { lowerName, value } = attr
  if (!lowerName.trim()) return 'An attribute has an empty name.'
  if (!isAllowedAttribute(tag, lowerName)) {
    return `Attribute "${lowerName}" is not allowed on <${tag}>.`
  }
  if (lowerName !== 'src' && value.length > MAX_ATTRIBUTE_VALUE_LENGTH) {
    return `Attribute "${lowerName}" exceeds length limit.`
  }
  if (lowerName === 'href') {
    const decoded = decodeHtmlEntities(value).trim()
    if (decoded.length > 0 && !decoded.startsWith('#')) {
      return 'Links may only reference local fragments (#).'
    }
  }
  if (lowerName === 'action' && tag === 'form') {
    const decoded = decodeHtmlEntities(value).trim()
    if (decoded.length > 0 && decoded !== '#') {
      return 'Forms may not target external endpoints.'
    }
  }
  if (lowerName === 'src' && tag === 'img') {
    const decoded = decodeHtmlEntities(value).trim()
    if (!isSafeDataImageUrl(decoded)) {
      return 'Images may only use bounded inline data URLs (png/jpeg/gif/webp).'
    }
  }
  if (lowerName === 'type' && tag === 'input') {
    if (value && !ALLOWED_INPUT_TYPES.has(value.toLowerCase())) {
      return `Input type "${value}" is not allowed.`
    }
  }
  if (lowerName === 'type' && tag === 'button') {
    const lower = value.toLowerCase()
    if (
      lower &&
      lower !== 'button' &&
      lower !== 'reset' &&
      lower !== 'submit'
    ) {
      return `Button type "${value}" is not allowed.`
    }
  }
  if (lowerName === 'name' && tag === 'meta') {
    if (value && !SAFE_META_NAMES.test(value)) {
      return `Meta name "${value}" is not allowed.`
    }
  }
  if (lowerName === 'xmlns' && tag === 'svg') {
    if (value !== 'http://www.w3.org/2000/svg') {
      return 'Invalid SVG namespace.'
    }
  }
  if (lowerName === 'style') {
    return unsafeCssReason(decodeHtmlEntities(value))
  }
  if (
    (lowerName === 'fill' ||
      lowerName === 'stroke' ||
      lowerName === 'clip-path') &&
    /url\(/i.test(value)
  ) {
    return unsafeCssReason(value)
  }
  return null
}

export function validateDesignFrameHtml(
  html: string,
): DesignHtmlValidationResult {
  const trimmed = html.trim()
  if (!trimmed) {
    return {
      ok: false,
      error: 'HTML content is empty.',
      issues: ['empty-html'],
    }
  }
  if (encoder.encode(trimmed).byteLength > DESIGN_MAX_HTML_BYTES_PER_FRAME) {
    return {
      ok: false,
      error: 'Frame HTML exceeds size limit.',
      issues: ['frame-html-oversized'],
    }
  }

  const structure = inspectStructure(trimmed)
  if (structure.malformed) {
    return {
      ok: false,
      error: 'HTML structure is incomplete or malformed.',
      issues: ['malformed-html'],
    }
  }

  const issues: string[] = []
  if (structure.elements.length > MAX_ELEMENTS) {
    issues.push('The document has too many elements.')
  }
  if (structure.maxDepth > MAX_DEPTH) {
    issues.push('The document is nested too deeply.')
  }
  if (structure.textLength > MAX_TEXT_LENGTH) {
    issues.push('The document text is too long.')
  }

  let cssLength = 0
  for (const block of structure.styleBlocks) {
    cssLength += block.length
    const reason = unsafeCssReason(block)
    if (reason) issues.push(reason)
  }

  const tags = new Set<string>()
  for (const element of structure.elements) {
    tags.add(element.tag)
    if (!ALLOWED_TAGS.has(element.tag)) {
      issues.push(`Element <${element.tag}> is not allowed.`)
      continue
    }
    if (element.attributes.length > MAX_ATTRIBUTES_PER_ELEMENT) {
      issues.push(`Element <${element.tag}> has too many attributes.`)
    }
    for (const attr of element.attributes) {
      if (attr.lowerName === 'style') cssLength += attr.value.length
      const issue = attributeIssue(element.tag, attr)
      if (issue) issues.push(issue)
      if (issues.length >= 12) break
    }
    if (issues.length >= 12) break
  }

  if (cssLength > MAX_CSS_LENGTH) {
    issues.push('The document CSS exceeds size limit.')
  }
  if (!tags.has('html') || !tags.has('body')) {
    issues.push('The document must contain <html> and <body> elements.')
  }

  const hasVisualElement = structure.elements.some((element) =>
    ['img', 'svg', 'input', 'button', 'select', 'textarea', 'table'].includes(
      element.tag,
    ),
  )
  if (structure.textLength === 0 && !hasVisualElement) {
    issues.push('The document has no meaningful visible content.')
  }

  if (issues.length > 0) {
    const deduped = [...new Set(issues)].slice(0, 12)
    return { ok: false, error: deduped[0], issues: deduped }
  }

  return { ok: true, html: trimmed }
}

export function validateDesignFrameSet(
  frames: readonly { id: string; html: string }[],
): { ok: true } | { ok: false; error: string; issues: string[] } {
  if (frames.length === 0) {
    return {
      ok: false,
      error: 'Design requires at least one frame.',
      issues: ['no-frames'],
    }
  }
  if (frames.length > DESIGN_MAX_FRAMES) {
    return {
      ok: false,
      error: `Design exceeds maximum of ${DESIGN_MAX_FRAMES} frames.`,
      issues: ['too-many-frames'],
    }
  }
  const seen = new Set<string>()
  let totalBytes = 0
  for (const frame of frames) {
    if (seen.has(frame.id)) {
      return {
        ok: false,
        error: `Duplicate frame id "${frame.id}".`,
        issues: ['duplicate-frame-id'],
      }
    }
    seen.add(frame.id)
    totalBytes += encoder.encode(frame.html).byteLength
    const result = validateDesignFrameHtml(frame.html)
    if (!result.ok) {
      return {
        ok: false,
        error: `${frame.id}: ${result.error}`,
        issues: result.issues.map((issue) => `${frame.id}: ${issue}`),
      }
    }
  }
  if (totalBytes > DESIGN_MAX_TOTAL_HTML_BYTES) {
    return {
      ok: false,
      error: 'Aggregate design HTML exceeds size limit.',
      issues: ['aggregate-html-oversized'],
    }
  }
  return { ok: true }
}
