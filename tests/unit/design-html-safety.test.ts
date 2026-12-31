import { describe, expect, it } from 'vitest'
import {
  buildDesignMeta,
  type DesignCanvasDocument,
  DESIGN_MAX_INLINE_DATA_URL_BYTES,
} from '../../src/lib/design/contracts'
import {
  finalizeFrameDocument,
  FRAME_DISPLAY_CHROME_MARKER,
  FRAME_DISPLAY_CSP,
  prepareFrameHtmlForDisplay,
} from '../../src/lib/design/frame-document'
import { validateDesignFrameHtml } from '../../src/lib/design/html-safety'
import {
  buildDesignZipArchive,
  computeCrc32,
  createZipArchive,
  sanitizeZipEntryName,
} from '../../src/lib/design/zip'

const VALID_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII='

function wrapDoc(body: string, head = ''): string {
  return `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8">${head}</head><body>${body}</body></html>`
}

function readZipEntries(archive: Uint8Array): Map<string, string> {
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength)
  const decoder = new TextDecoder()
  const entries = new Map<string, string>()
  let offset = 0
  while (offset + 30 <= archive.byteLength) {
    const signature = view.getUint32(offset, true)
    if (signature !== 0x04034b50) break
    const crc = view.getUint32(offset + 14, true)
    const compressedSize = view.getUint32(offset + 18, true)
    const nameLen = view.getUint16(offset + 26, true)
    const extraLen = view.getUint16(offset + 28, true)
    const name = decoder.decode(archive.subarray(offset + 30, offset + 30 + nameLen))
    const dataStart = offset + 30 + nameLen + extraLen
    const data = archive.subarray(dataStart, dataStart + compressedSize)
    expect(computeCrc32(data)).toBe(crc)
    entries.set(name, decoder.decode(data))
    offset = dataStart + compressedSize
  }
  return entries
}

describe('design HTML safety validator', () => {
  it('accepts clean self-contained HTML with inline CSS and inline SVG', () => {
    const html = wrapDoc(
      `<main><h1>Kopi Senja</h1><form autocomplete="off"><input type="text" placeholder="Cari"></form><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#c2410c"/><stop offset="100%" stop-color="#7c2d12"/></linearGradient></defs><circle cx="12" cy="12" r="10" fill="url(#g)"/></svg><img src="${VALID_PNG_DATA_URL}" alt="icon"><a href="#menu">Menu</a></main>`,
      '<style>html{scroll-behavior:smooth;overscroll-behavior:contain}body{margin:0;background:#faf7f2;color:#2c1d11}</style>',
    )
    expect(validateDesignFrameHtml(html).ok).toBe(true)
  })

  it('rejects scripts, event handlers, iframes, embeds, links, bases, and SVG active tags', () => {
    const badDocs = [
      wrapDoc('<script>alert(1)</script><p>Hi</p>'),
      wrapDoc('<button onclick="alert(1)">Click</button>'),
      wrapDoc('<img src="x" onerror="alert(1)">'),
      wrapDoc('<iframe src="https://evil.example"></iframe><p>Hi</p>'),
      wrapDoc('<object data="evil.swf"></object><p>Hi</p>'),
      wrapDoc('<embed src="evil.swf"><p>Hi</p>'),
      wrapDoc('<p>Hi</p>', '<link rel="stylesheet" href="https://evil.example/a.css">'),
      wrapDoc('<p>Hi</p>', '<base href="https://evil.example/">'),
      wrapDoc('<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><p>x</p></foreignObject></svg>'),
      wrapDoc('<svg xmlns="http://www.w3.org/2000/svg"><use href="#x"/></svg>'),
      wrapDoc('<video controls></video><p>Hi</p>'),
      wrapDoc('<audio controls></audio><p>Hi</p>'),
    ]
    for (const doc of badDocs) {
      expect(validateDesignFrameHtml(doc).ok).toBe(false)
    }
  })

  it('rejects unsafe navigation, external form endpoints, and forbidden attributes', () => {
    const badDocs = [
      wrapDoc('<a href="https://evil.example">Go</a>'),
      wrapDoc('<a href="javascript:alert(1)">Go</a>'),
      wrapDoc('<a href="&#106;avascript:alert(1)">Go</a>'),
      wrapDoc('<a href="#ok" target="_blank">Go</a>'),
      wrapDoc('<a href="#ok" download="x.html">Go</a>'),
      wrapDoc('<a href="#ok" ping="https://track.example">Go</a>'),
      wrapDoc('<form action="https://evil.example/steal"><button>Pay</button></form>'),
      wrapDoc('<form method="post"><button>Pay</button></form>'),
      wrapDoc('<button formaction="https://evil.example">Send</button>'),
      wrapDoc('<p>Hi</p>', '<meta http-equiv="refresh" content="0;url=https://evil.example">'),
    ]
    for (const doc of badDocs) {
      expect(validateDesignFrameHtml(doc).ok).toBe(false)
    }
  })

  it('enforces external asset and inline data URL limits', () => {
    expect(
      validateDesignFrameHtml(
        wrapDoc('<img src="https://evil.example/pic.png" alt="photo">'),
      ).ok,
    ).toBe(false)
    expect(
      validateDesignFrameHtml(
        wrapDoc('<img src="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=" alt="svg">'),
      ).ok,
    ).toBe(false)

    const oversizedDataUrl = `data:image/png;base64,${'A'.repeat(DESIGN_MAX_INLINE_DATA_URL_BYTES + 128)}`
    expect(
      validateDesignFrameHtml(wrapDoc(`<img src="${oversizedDataUrl}" alt="big">`)).ok,
    ).toBe(false)
  })

  it('rejects unsafe CSS rules and hex-escaped bypasses', () => {
    const badCss = [
      '@import url("https://evil.example/a.css");',
      '@font-face{font-family:x;src:url("https://evil.example/x.woff2")}',
      'body{background:url("https://evil.example/bg.png")}',
      'body{width:expression(alert(1))}',
      'body{behavior:url(#default#VML)}',
      'body{-moz-binding:url("https://evil.example/x.xml")}',
      'body{background:image-set("https://evil.example/a.png" 1x)}',
      'body{background:url(\n"https://evil.example/bg.png"\n)}',
      'body{background:url ("https://evil.example/bg.png")}',
      'body{background:url("https://evil.example/bg.png',
      '@\\69mport "https://evil.example/a.css";',
      'body{background:\\75rl(https://evil.example/bg.png)}',
    ]
    for (const css of badCss) {
      expect(
        validateDesignFrameHtml(wrapDoc('<p>Content</p>', `<style>${css}</style>`)).ok,
      ).toBe(false)
    }
  })

  it('rejects malformed, rootless, or empty HTML', () => {
    expect(validateDesignFrameHtml('').ok).toBe(false)
    expect(validateDesignFrameHtml('<div>no root</div>').ok).toBe(false)
    expect(validateDesignFrameHtml(wrapDoc('   ')).ok).toBe(false)
    expect(
      validateDesignFrameHtml(wrapDoc('<p>ok</p>', '<style>body{color:red}')).ok,
    ).toBe(false)
    expect(validateDesignFrameHtml('<!DOCTYPE html><html><!-- unclosed').ok).toBe(false)
  })
})

describe('frame display isolation wrapper', () => {
  it('injects strict CSP and display chrome idempotently while preserving canonical html tag attributes', () => {
    const canonical =
      '<!DOCTYPE html><html lang="id" dir="ltr"><head><title>Home</title></head><body><h1>Halo</h1></body></html>'
    const display = prepareFrameHtmlForDisplay(canonical)
    expect(display).toContain('<html lang="id" dir="ltr">')
    expect(display).toContain(FRAME_DISPLAY_CSP)
    expect(display).toContain(FRAME_DISPLAY_CHROME_MARKER)
    expect(display).toContain("script-src 'none'")
    expect(display).toContain("form-action 'none'")
    expect(display).toContain("base-uri 'none'")
    expect(prepareFrameHtmlForDisplay(display)).toBe(display)
    expect(canonical).not.toContain(FRAME_DISPLAY_CHROME_MARKER)
    expect(finalizeFrameDocument('<h1>Hi</h1>')).toContain('<!DOCTYPE html>')
  })
})

describe('design ZIP source archive builder', () => {
  it('sanitizes paths, deduplicates filenames, and produces valid CRC-checked PKZIP archives', () => {
    expect(sanitizeZipEntryName('../../etc/passwd')).toBe('passwd')
    const rawArchive = createZipArchive([
      { fileName: '../dup.html', data: new TextEncoder().encode('first') },
      { fileName: 'dup.html', data: new TextEncoder().encode('second') },
    ])
    const rawEntries = readZipEntries(rawArchive)
    expect(rawEntries.get('dup.html')).toBe('first')
    expect(rawEntries.get('dup-2.html')).toBe('second')

    const doc: DesignCanvasDocument = {
      schemaVersion: 1,
      kind: 'design-canvas',
      title: 'Coffee House',
      platform: 'mobile',
      frames: [
        {
          id: 'home',
          name: 'Home',
          width: 390,
          height: 844,
          html: wrapDoc('<h1>Home</h1>'),
          position: { x: 80, y: 80 },
        },
        {
          id: 'menu',
          name: 'Menu',
          width: 390,
          height: 844,
          html: wrapDoc('<h1>Menu</h1>'),
          position: { x: 582, y: 80 },
        },
      ],
    }
    const archive = buildDesignZipArchive(doc)
    const entries = readZipEntries(archive)
    expect(entries.has('01-home.html')).toBe(true)
    expect(entries.has('02-menu.html')).toBe(true)
    expect(entries.has('README.txt')).toBe(true)
    expect(entries.get('01-home.html')).toContain('<h1>Home</h1>')
    expect(entries.get('02-menu.html')).toContain('<h1>Menu</h1>')
    expect(buildDesignMeta(doc).frameCount).toBe(2)
    expect(archive[archive.length - 22]).toBe(0x50)
    expect(archive[archive.length - 21]).toBe(0x4b)
  })
})
