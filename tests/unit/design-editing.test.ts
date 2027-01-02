import { createHash } from 'node:crypto'
import { parse } from 'parse5'
import { describe, expect, it } from 'vitest'
import { DESIGN_EDIT_BRIDGE_SCRIPT } from '../../src/lib/design/bridge-script'
import type { DesignCanvasDocument } from '../../src/lib/design/contracts'
import { sha256Base64 } from '../../src/lib/design/sha256'
import {
  applyInlineText,
  DESIGN_BRIDGE_HASH,
  DESIGN_BRIDGE_INIT,
  initBridgeMessage,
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
  classifyDesignRevisionScope,
  resolveDesignRevisionScope,
} from '../../src/lib/design/mutations'
import {
  clearDesignProcessingIfActive,
  isDesignClarificationFollowUp,
  reduceDesignProcessingState,
} from '../../src/lib/design/revision-processing'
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
    expect(
      classifyDesignRevisionScope(
        doc,
        'Do not delete menu page; change background',
        'home',
      ),
    ).toMatchObject({ kind: 'clarification', reason: 'negated_mutation' })
    expect(
      classifyDesignRevisionScope(
        doc,
        'Add a Profile page and delete the Menu page',
        'home',
      ),
    ).toMatchObject({ kind: 'clarification', reason: 'mixed_structural' })
    expect(
      classifyDesignRevisionScope(
        doc,
        'Tambahkan 2 halaman Profile dan Settings',
        'home',
      ),
    ).toMatchObject({ kind: 'clarification', reason: 'multi_frame_add' })
    expect(
      classifyDesignRevisionScope(doc, 'Ubah background'),
    ).toMatchObject({ kind: 'clarification', reason: 'ambiguous_target' })
    expect(() =>
      classifyDesignRevisionScope(doc, 'Ubah background', 'missing'),
    ).toThrow('Selected frame is no longer available.')
    expect(() =>
      classifyDesignRevisionScope(doc, 'Delete all pages', 'home'),
    ).toThrow('At least one frame must remain.')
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
  it('accepts only transferred-port bridge payloads of the bounded schema', () => {
    const data = {
      type: 'design-text-edit',
      elementId: '123',
      text: 'hello',
    }
    const portEvent = (payload: unknown, origin = '') =>
      ({ origin, data: payload }) as MessageEvent
    expect(readBridgeMessage(portEvent(data))).toEqual(data)
    expect(readBridgeMessage(portEvent(data, 'null'))).toBeNull()
    expect(readBridgeMessage(portEvent(data, 'http://localhost:3000'))).toBeNull()
    expect(
      readBridgeMessage(portEvent({ ...data, text: 'x'.repeat(12001) })),
    ).toBeNull()
    expect(readBridgeMessage(portEvent({ ...data, type: 'execute' }))).toBeNull()
    expect(
      readBridgeMessage(portEvent({ type: 'design-text-edit', elementId: 'abc' })),
    ).toBeNull()
    expect(
      readBridgeMessage(portEvent({ type: 'design-text-ready', channel: 'x' })),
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
    const channel = crypto.randomUUID()
    expect(initBridgeMessage(channel)).toEqual({
      type: DESIGN_BRIDGE_INIT,
      channel,
    })
    expect(securityHeaders('nonce').get('Content-Security-Policy')).toContain(
      DESIGN_BRIDGE_HASH,
    )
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
  it('computes the CSP hash without node crypto so the client bundle stays valid', () => {
    for (const value of [
      '',
      'a',
      'abc',
      'x'.repeat(55),
      'x'.repeat(56),
      'x'.repeat(64),
      DESIGN_EDIT_BRIDGE_SCRIPT,
      'unicode ✓ ünïcode 🎨',
    ])
      expect(sha256Base64(value)).toBe(
        createHash('sha256').update(value).digest('base64'),
      )
  })
  it('requests a port over the cross-origin-safe channel and never reads parent', () => {
    const editable = prepareEditableFrame(source, crypto.randomUUID())
    expect(editable).toContain('design-text-init')
    expect(editable).toContain('design-text-request')
    expect(editable).toContain('event.ports')
    expect(editable).toContain('window.top.postMessage')
    expect(editable).not.toContain('window.parent')
  })
})

describe('design revision processing state and clarification follow-up', () => {
  const artId = '10000000-0000-4000-8000-000000000001'
  const verId = '20000000-0000-4000-8000-000000000001'
  const msgId = '30000000-0000-4000-8000-000000000001'
  const convId = '40000000-0000-4000-8000-000000000001'
  const genA = '50000000-0000-4000-8000-000000000001'
  const genB = '50000000-0000-4000-8000-000000000002'

  it('tracks affected frames per generationId, clears on terminal events, and ignores late events', () => {
    let state = reduceDesignProcessingState(
      null,
      {
        type: 'artifact-status',
        generationId: genA,
        modelId: 'model-a',
        kind: 'design-canvas',
        operation: 'revise',
        phase: 'preparing',
        sourceArtifactId: artId,
        sourceVersionId: verId,
        designFrameIds: ['menu'],
      },
      genA,
    )
    expect(state).toEqual({
      generationId: genA,
      artifactId: artId,
      ids: ['menu'],
    })

    // Late event from genA after genB started must not overwrite genB.
    state = reduceDesignProcessingState(
      { generationId: genB, artifactId: artId, ids: ['home'] },
      {
        type: 'artifact-done',
        generationId: genA,
        modelId: 'model-a',
        kind: 'design-canvas',
        operation: 'revise',
        status: 'completed',
        messageId: msgId,
        conversationId: convId,
      },
      genB,
    )
    expect(state).toEqual({
      generationId: genB,
      artifactId: artId,
      ids: ['home'],
    })

    // Terminal failure or error clears active generation state.
    expect(
      reduceDesignProcessingState(
        state,
        {
          type: 'artifact-error',
          generationId: genB,
          modelId: 'model-a',
          kind: 'design-canvas',
          operation: 'revise',
          code: 'ERR-016',
          retryable: true,
        },
        genB,
      ),
    ).toBeNull()

    expect(clearDesignProcessingIfActive(state, genA)).toEqual(state)
    expect(clearDesignProcessingIfActive(state, genB)).toBeNull()
  })

  it('detects clarification follow-ups without hijacking unrelated chat', () => {
    expect(
      isDesignClarificationFollowUp('Halaman Menu', ['home', 'menu']),
    ).toBe(true)
    expect(
      isDesignClarificationFollowUp('Semuanya', ['home', 'menu']),
    ).toBe(true)
    expect(
      isDesignClarificationFollowUp('Ubah background jadi biru', ['home']),
    ).toBe(true)
    expect(
      isDesignClarificationFollowUp('Apa perbedaan React dan Vue?', [
        'home',
        'menu',
      ]),
    ).toBe(false)
  })
})
