import { describe, expect, it } from 'vitest'
import {
  buildDesignArtifactFileName,
  buildDesignDownloadFileName,
  buildDesignMeta,
  DESIGN_MAX_FRAMES,
  DESIGN_MAX_HTML_BYTES_PER_FRAME,
  DESIGN_MAX_TOTAL_HTML_BYTES,
  designCanvasDocumentSchema,
  designCanvasLayoutPatchSchema,
  mergeDesignLayoutState,
  reconcileDesignLayout,
} from '../../src/lib/design/contracts'
import {
  buildDesignCanvasCorrectionSystemPrompt,
  buildDesignCanvasSystemPrompt,
} from '../../src/lib/design/prompt'
import {
  DESIGN_BLOCK_CLOSE,
  DESIGN_BLOCK_OPEN,
  DESIGN_FRAME_CLOSE,
  detectDesignFrameSection,
  parseDesignCanvasPayload,
} from '../../src/lib/design/protocol'

function sampleHtml(title: string, extraBody = ''): string {
  return `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>body{font-family:system-ui,sans-serif;background:#faf8f5;color:#1c1917}</style>
</head>
<body>
<main><h1>${title}</h1><p>Static UI prototype content.</p>${extraBody}</main>
</body>
</html>`
}

function buildPayload(
  header: Record<string, unknown>,
  frames: Array<{
    id: string
    name: string
    width: number
    height: number
    html: string
    closed?: boolean
  }>,
): string {
  const frameBlocks = frames.map((frame) => {
    const close = frame.closed === false ? '' : `\n${DESIGN_FRAME_CLOSE}`
    return `<<<ZONALLM_FRAME id="${frame.id}" name="${frame.name}" width="${frame.width}" height="${frame.height}">>>\n${frame.html}${close}`
  })
  return [
    DESIGN_BLOCK_OPEN,
    JSON.stringify(header),
    ...frameBlocks,
    DESIGN_BLOCK_CLOSE,
  ].join('\n')
}

describe('design canvas contracts and protocol', () => {
  it('parses a valid single-frame design and places it at initial canvas coordinates', () => {
    const raw = buildPayload(
      {
        title: 'SaaS Project Workspace',
        platform: 'desktop',
        concept: 'Calm editorial layout with warm neutral canvas',
      },
      [
        {
          id: 'landing',
          name: 'Landing Page',
          width: 1440,
          height: 900,
          html: sampleHtml('Landing Page'),
        },
      ],
    )

    const result = parseDesignCanvasPayload(raw)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.document.kind).toBe('design-canvas')
    expect(result.document.schemaVersion).toBe(1)
    expect(result.document.title).toBe('SaaS Project Workspace')
    expect(result.document.platform).toBe('desktop')
    expect(result.document.frames).toHaveLength(1)
    expect(result.document.frames[0].id).toBe('landing')
    expect(result.document.frames[0].width).toBe(1440)
    expect(result.document.frames[0].height).toBe(900)
    expect(result.document.frames[0].device).toBe('desktop')
    expect(result.document.frames[0].position).toEqual({ x: 80, y: 80 })
    expect(buildDesignMeta(result.document)).toEqual({
      frameCount: 1,
      platform: 'desktop',
      frameIds: ['landing'],
    })
  })

  it('parses multiple cohesive frames without overlap', () => {
    const raw = buildPayload(
      { title: 'Coffee House', platform: 'mobile' },
      [
        {
          id: 'home',
          name: 'Home',
          width: 390,
          height: 844,
          html: sampleHtml('Home'),
        },
        {
          id: 'menu',
          name: 'Menu',
          width: 390,
          height: 844,
          html: sampleHtml('Menu'),
        },
        {
          id: 'checkout',
          name: 'Checkout',
          width: 390,
          height: 844,
          html: sampleHtml('Checkout'),
        },
      ],
    )

    const result = parseDesignCanvasPayload(raw)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.document.frames.map((f) => f.id)).toEqual([
      'home',
      'menu',
      'checkout',
    ])
    const [home, menu, checkout] = result.document.frames
    expect(menu.position.x).toBeGreaterThan(home.position.x + home.width)
    expect(checkout.position.x).toBeGreaterThan(menu.position.x + menu.width)
  })

  it('rejects duplicate frame IDs and duplicate frame names', () => {
    const dupIdRaw = buildPayload({ title: 'Dup IDs', platform: 'mobile' }, [
      { id: 'home', name: 'Home', width: 390, height: 844, html: sampleHtml('Home') },
      { id: 'home', name: 'Menu', width: 390, height: 844, html: sampleHtml('Menu') },
    ])
    expect(parseDesignCanvasPayload(dupIdRaw).ok).toBe(false)

    const dupNameDoc = designCanvasDocumentSchema.safeParse({
      schemaVersion: 1,
      kind: 'design-canvas',
      title: 'Dup Names',
      platform: 'mobile',
      frames: [
        {
          id: 'home-a',
          name: 'Home',
          width: 390,
          height: 844,
          html: sampleHtml('Home'),
          position: { x: 0, y: 0 },
        },
        {
          id: 'home-b',
          name: 'home',
          width: 390,
          height: 844,
          html: sampleHtml('Home'),
          position: { x: 500, y: 0 },
        },
      ],
    })
    expect(dupNameDoc.success).toBe(false)
  })

  it('rejects missing envelope, invalid header JSON, unclosed frame, and trailing output', () => {
    expect(parseDesignCanvasPayload('<div>not wrapped</div>').ok).toBe(false)
    expect(
      parseDesignCanvasPayload(
        `${DESIGN_BLOCK_OPEN}\n{bad-json}\n<<<ZONALLM_FRAME id="a" name="A" width="390" height="844">>>\n${sampleHtml('A')}\n${DESIGN_FRAME_CLOSE}\n${DESIGN_BLOCK_CLOSE}`,
      ).ok,
    ).toBe(false)

    const unclosed = buildPayload({ title: 'Truncated', platform: 'mobile' }, [
      {
        id: 'home',
        name: 'Home',
        width: 390,
        height: 844,
        html: sampleHtml('Home'),
        closed: false,
      },
    ])
    expect(parseDesignCanvasPayload(unclosed).ok).toBe(false)

    const withTrailing = `${buildPayload(
      { title: 'Extra', platform: 'desktop' },
      [
        {
          id: 'home',
          name: 'Home',
          width: 1440,
          height: 900,
          html: sampleHtml('Home'),
        },
      ],
    )}\nextra prose`
    expect(parseDesignCanvasPayload(withTrailing).ok).toBe(false)
  })

  it('rejects out-of-range dimensions, frame count overflow, and oversized HTML', () => {
    const badDims = buildPayload({ title: 'Bad Dims', platform: 'desktop' }, [
      {
        id: 'tiny',
        name: 'Tiny',
        width: 100,
        height: 900,
        html: sampleHtml('Tiny'),
      },
    ])
    expect(parseDesignCanvasPayload(badDims).ok).toBe(false)

    const tooManyFrames = Array.from(
      { length: DESIGN_MAX_FRAMES + 1 },
      (_, i) => ({
        id: `screen-${i + 1}`,
        name: `Screen ${i + 1}`,
        width: 390,
        height: 844,
        html: sampleHtml(`Screen ${i + 1}`),
      }),
    )
    expect(
      parseDesignCanvasPayload(
        buildPayload({ title: 'Too Many', platform: 'mobile' }, tooManyFrames),
      ).ok,
    ).toBe(false)

    const oversizedHtml = sampleHtml(
      'Big',
      `<p>${'x'.repeat(DESIGN_MAX_HTML_BYTES_PER_FRAME)}</p>`,
    )
    expect(
      parseDesignCanvasPayload(
        buildPayload({ title: 'Oversize', platform: 'desktop' }, [
          {
            id: 'big',
            name: 'Big',
            width: 1440,
            height: 900,
            html: oversizedHtml,
          },
        ]),
      ).ok,
    ).toBe(false)

    const perFrameLarge = `<p>${'a'.repeat(100_000)}</p>`
    const aggregateOverflow = Array.from({ length: 6 }, (_, i) => ({
      id: `f-${i + 1}`,
      name: `Frame ${i + 1}`,
      width: 1440,
      height: 900,
      html: sampleHtml(`Frame ${i + 1}`, perFrameLarge),
      position: { x: i * 1500, y: 0 },
    }))
    const aggCheck = designCanvasDocumentSchema.safeParse({
      schemaVersion: 1,
      kind: 'design-canvas',
      title: 'Aggregate Overflow',
      platform: 'desktop',
      frames: aggregateOverflow,
    })
    expect(aggCheck.success).toBe(false)
    expect(DESIGN_MAX_TOTAL_HTML_BYTES).toBe(512 * 1024)
  })

  it('detects latest frame name while streaming', () => {
    const partial = `${DESIGN_BLOCK_OPEN}\n{"title":"Coffee","platform":"mobile"}\n<<<ZONALLM_FRAME id="home" name="Home" width="390" height="844">>>\n<html>...<<<ZONALLM_FRAME id="menu" name="Menu Kopi" width="390" height="844">>>`
    expect(detectDesignFrameSection(partial)).toBe('Menu Kopi')
    expect(detectDesignFrameSection(DESIGN_BLOCK_OPEN)).toBeNull()
  })

  it('accepts a real-world two-bracket frame opener while keeping attribute and closing checks strict', () => {
    const twoBracket = [
      DESIGN_BLOCK_OPEN,
      JSON.stringify({ title: 'Kopi', platform: 'mobile' }),
      '<<<ZONALLM_FRAME id="home" name="Home" width="390" height="844">>',
      sampleHtml('Home'),
      DESIGN_FRAME_CLOSE,
      DESIGN_BLOCK_CLOSE,
    ].join('\n')
    const parsed = parseDesignCanvasPayload(twoBracket)
    expect(parsed.ok).toBe(true)

    const badAttr = [
      DESIGN_BLOCK_OPEN,
      JSON.stringify({ title: 'Kopi', platform: 'mobile' }),
      '<<<ZONALLM_FRAME id="home" name="Home" width="390" height="844" extra>>',
      sampleHtml('Home'),
      DESIGN_FRAME_CLOSE,
      DESIGN_BLOCK_CLOSE,
    ].join('\n')
    expect(parseDesignCanvasPayload(badAttr).ok).toBe(false)
  })

  it('reconciles and merges layout metadata independently of HTML content', () => {
    const frames = [
      {
        id: 'home',
        name: 'Home',
        width: 390,
        height: 844,
        html: sampleHtml('Home'),
        position: { x: 80, y: 80 },
      },
      {
        id: 'menu',
        name: 'Menu',
        width: 390,
        height: 844,
        html: sampleHtml('Menu'),
        position: { x: 582, y: 80 },
      },
    ]

    const merged = mergeDesignLayoutState(
      { frames: { home: { position: { x: 200, y: 120 } }, stale: { position: { x: 9, y: 9 } } } },
      { frames: { menu: { position: { x: 700, y: 140 } } }, viewport: { zoom: 0.8, pan: { x: 10, y: 20 } } },
      new Set(['home', 'menu']),
    )
    expect(merged.frames).toEqual({
      home: { position: { x: 200, y: 120 } },
      menu: { position: { x: 700, y: 140 } },
    })
    expect(merged.viewport).toEqual({ zoom: 0.8, pan: { x: 10, y: 20 } })

    const reconciled = reconcileDesignLayout(frames, merged)
    expect(reconciled[0].position).toEqual({ x: 200, y: 120 })
    expect(reconciled[1].position).toEqual({ x: 700, y: 140 })
    expect(reconciled[0].html).toBe(frames[0].html)
    expect(reconciled[1].html).toBe(frames[1].html)

    expect(designCanvasLayoutPatchSchema.safeParse({}).success).toBe(false)
    expect(
      designCanvasLayoutPatchSchema.safeParse({
        viewport: { zoom: 99, pan: { x: 0, y: 0 } },
      }).success,
    ).toBe(false)
  })

  it('produces safe filenames for single-frame and multi-frame downloads', () => {
    expect(buildDesignArtifactFileName('Coffee House / App')).toBe(
      'coffee-house-app.design.json',
    )
    expect(buildDesignDownloadFileName('Coffee House / App', 1)).toBe(
      'coffee-house-app.html',
    )
    expect(buildDesignDownloadFileName('Coffee House / App', 3)).toBe(
      'coffee-house-app.zip',
    )
    expect(buildDesignDownloadFileName('../../../', 2)).toBe('design.zip')
  })

  it('keeps the correction prompt delta-only without duplicating the full design system prompt', () => {
    const base = buildDesignCanvasSystemPrompt()
    const correction = buildDesignCanvasCorrectionSystemPrompt([
      'home: Element <script> is not allowed.',
    ])
    expect(base).toContain('platform "desktop"')
    expect(correction).toContain('home: Element <script> is not allowed.')
    expect(correction).not.toContain('FRAME COUNT & DIMENSIONS:')
  })
})
