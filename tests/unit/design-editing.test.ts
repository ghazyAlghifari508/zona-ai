import { createHash } from 'node:crypto'
import { parse } from 'parse5'
import { describe, expect, it } from 'vitest'
import { DESIGN_EDIT_BRIDGE_SCRIPT } from '../../src/lib/design/bridge-script'
import type { DesignCanvasDocument } from '../../src/lib/design/contracts'
import {
  applyInlineText,
  DESIGN_BRIDGE_HASH,
  prepareEditableFrame,
  readBridgeMessage,
  textTargets,
} from '../../src/lib/design/editing-bridge'
import {
  FRAME_DISPLAY_CSP,
  prepareFrameHtmlForDisplay,
} from '../../src/lib/design/frame-document'
import {
  applyDesignRevision,
  applySourceEdits,
  resolveDesignRevisionScope,
} from '../../src/lib/design/mutations'
import { securityHeaders } from '../../src/lib/security/response'

const source =
  '<!DOCTYPE html><html><head><style>body{color:red}</style></head><body><p class="first">Same</p><p class="second">Same</p></body></html>'
const doc: DesignCanvasDocument = {
  schemaVersion: 1,
  kind: 'design-canvas',
  title: 'Coffee',
  platform: 'desktop',
  frames: ['home', 'menu', 'checkout'].map((id, index) => ({
    id,
    name: id,
    html: source,
    width: 400,
    height: 800,
    position: { x: index * 600, y: 0 },
  })),
}
const revised = source.replace('color:red', 'color:green')

describe('canonical design mutations', () => {
  it('changes one HTML source and preserves unrelated frame identity and layout', () => {
    const next = applySourceEdits(doc, [{ frameId: 'menu', html: revised }])
    expect(next.frames[0]).toEqual(doc.frames[0])
    expect(next.frames[2]).toEqual(doc.frames[2])
    expect(next.frames[1]).toMatchObject({
      id: 'menu',
      position: doc.frames[1].position,
    })
    expect(next.frames[1].html).toContain('color:green')
  })
  it('rejects duplicate and unknown targets and unsafe HTML', () => {
    expect(() =>
      applySourceEdits(doc, [
        { frameId: 'home', html: source },
        { frameId: 'home', html: revised },
      ]),
    ).toThrow()
    expect(() =>
      applySourceEdits(doc, [{ frameId: 'missing', html: source }]),
    ).toThrow()
    expect(() =>
      applySourceEdits(doc, [
        {
          frameId: 'menu',
          html: source.replace('</body>', '<script>alert(1)</script></body>'),
        },
      ]),
    ).toThrow()
  })
  it('scopes selected, named, multiple and all-page edits', () => {
    expect(
      resolveDesignRevisionScope(doc, 'Ubah background halaman ini', 'menu')
        .frameIds,
    ).toEqual(['menu'])
    expect(
      resolveDesignRevisionScope(doc, 'Perbaiki halaman checkout', 'menu')
        .frameIds,
    ).toEqual(['checkout'])
    expect(
      resolveDesignRevisionScope(doc, 'Update home and checkout', 'menu')
        .frameIds,
    ).toEqual(['home', 'checkout'])
    expect(
      resolveDesignRevisionScope(doc, 'Ubah semua halaman', 'menu').frameIds,
    ).toEqual(['home', 'menu', 'checkout'])
    expect(() => resolveDesignRevisionScope(doc, 'Ubah background')).toThrow()
  })
  it('requires clarification for explicitly negated structural operations', () => {
    expect(() =>
      resolveDesignRevisionScope(
        doc,
        'Do not delete menu page; change background',
        'home',
      ),
    ).toThrow()
    expect(() =>
      resolveDesignRevisionScope(doc, 'Jangan hapus halaman Menu', 'menu'),
    ).toThrow()
  })
  it('rejects out-of-scope revisions atomically', () => {
    const scope = resolveDesignRevisionScope(
      doc,
      'Update the background',
      'menu',
    )
    expect(() =>
      applyDesignRevision(
        doc,
        scope,
        JSON.stringify({ replace: [{ frameId: 'home', html: revised }] }),
      ),
    ).toThrow()
    expect(() =>
      applyDesignRevision(
        doc,
        scope,
        JSON.stringify({
          replace: [{ frameId: 'menu', html: revised }],
          delete: ['home'],
        }),
      ),
    ).toThrow()
    expect(
      applyDesignRevision(
        doc,
        scope,
        JSON.stringify({ replace: [{ frameId: 'menu', html: revised }] }),
      ).frames[0],
    ).toEqual(doc.frames[0])
  })
  it('adds a unique frame outside existing layout and removes only explicit targets', () => {
    const next = applyDesignRevision(
      doc,
      resolveDesignRevisionScope(doc, 'Tambahkan halaman Profile', 'menu'),
      JSON.stringify({
        replace: [],
        delete: [],
        add: [
          {
            id: 'profile',
            name: 'Profile',
            width: 400,
            height: 800,
            html: source,
          },
        ],
      }),
    )
    expect(next.frames.slice(0, 3)).toEqual(doc.frames)
    expect(next.frames[3].position.x).toBeGreaterThan(
      doc.frames[2].position.x + doc.frames[2].width,
    )
    const removed = applyDesignRevision(
      doc,
      resolveDesignRevisionScope(doc, 'Hapus halaman menu', 'home'),
      JSON.stringify({ replace: [], add: [], delete: ['menu'] }),
    )
    expect(removed.frames).toEqual([doc.frames[0], doc.frames[2]])
  })
})

describe('bounded editing bridge', () => {
  it('maps duplicate text to unique source offsets and escapes plain text', () => {
    const targets = textTargets(source)
    expect(targets).toHaveLength(2)
    expect(targets[0].id).not.toEqual(targets[1].id)
    const next = applyInlineText(source, targets[1].id, '<script>&')
    expect(textTargets(next)).toHaveLength(2)
    expect(next).toContain('&lt;script&gt;&amp;')
    expect(next.slice(0, targets[1].start)).toEqual(
      source.slice(0, targets[1].start),
    )
    expect(() => applyInlineText(source, '999999', 'invalid')).toThrow()
  })
  it('binds bridge to the specific window, channel, schema and bounded payload', () => {
    const channel = crypto.randomUUID()
    const data = {
      type: 'design-text-edit',
      channel,
      elementId: '123',
      text: 'hello',
    }
    const event = new MessageEvent('message', {
      origin: 'null',
      source: window,
      data,
    })
    expect(readBridgeMessage(event, window, channel)).toEqual(data)
    expect(readBridgeMessage(event, null, channel)).toBeNull()
    expect(readBridgeMessage(event, window, crypto.randomUUID())).toBeNull()
    expect(
      readBridgeMessage(
        new MessageEvent('message', {
          origin: 'null',
          source: window,
          data: { ...data, text: 'x'.repeat(12001) },
        }),
        window,
        channel,
      ),
    ).toBeNull()
    expect(
      readBridgeMessage(
        new MessageEvent('message', {
          origin: 'null',
          source: window,
          data: { ...data, type: 'execute' },
        }),
        window,
        channel,
      ),
    ).toBeNull()
  })
  it('places CSP in the real parsed head even when source contains a lookalike marker or head in a comment', () => {
    const display = prepareFrameHtmlForDisplay(
      source.replace(
        '<head>',
        '<!-- <head> data-zonallm-frame-chrome --><head>',
      ),
    )
    const root = parse(display)
    const html = root.childNodes.find(
      (node) => 'tagName' in node && node.tagName === 'html',
    )
    if (!html || !('childNodes' in html)) throw new Error('Invalid display')
    const head = html.childNodes.find(
      (node) => 'tagName' in node && node.tagName === 'head',
    )
    if (!head || !('childNodes' in head)) throw new Error('Missing head')
    const first = head.childNodes[0]
    expect(
      'attrs' in first &&
        first.attrs.find((attr) => attr.name === 'content')?.value,
    ).toBe(FRAME_DISPLAY_CSP)
  })
  it('allows only the application bridge hash and rejects unsafe canonical content', () => {
    expect(DESIGN_BRIDGE_HASH).toBe(
      'sha256-' +
        createHash('sha256').update(DESIGN_EDIT_BRIDGE_SCRIPT).digest('base64'),
    )
    expect(securityHeaders('nonce').get('Content-Security-Policy')).toContain(
      DESIGN_BRIDGE_HASH,
    )
    const channel = crypto.randomUUID()
    expect(() => prepareEditableFrame(source, channel)).not.toThrow()
    expect(() =>
      prepareEditableFrame(
        source.replace('</body>', '<script>alert(1)</script></body>'),
        channel,
      ),
    ).toThrow()
    expect(() =>
      prepareEditableFrame(
        source.replace('class="first"', 'data-zona-edit-element="99"'),
        channel,
      ),
    ).toThrow()
  })
})
