import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ArtifactCanvas } from '../../src/components/artifacts/ArtifactCanvas'
import { DesignCanvasSurface } from '../../src/components/artifacts/design/DesignCanvasPreview'
import { ArtifactProgress } from '../../src/components/chat/ArtifactProgress'
import { DesignArtifactCard } from '../../src/components/chat/DesignArtifactCard'
import type {
  ArtifactDetail,
  ArtifactSummary,
} from '../../src/lib/artifacts/contracts'
import { DESIGN_CANVAS_MIME_TYPE } from '../../src/lib/artifacts/contracts'
import type { ArtifactWorkspaceState } from '../../src/lib/artifacts/workspace-state'
import type { DesignCanvasDocument } from '../../src/lib/design/contracts'

vi.mock('../../src/components/chat/useModelCatalog', () => ({
  useModelCatalog: () => [
    { id: 'model-a', displayName: 'Model Alpha', provider: 'zona' },
  ],
  findCatalogEntry: (
    catalog: Array<{ id: string; displayName: string }>,
    id: string,
  ) => catalog.find((entry) => entry.id === id) ?? null,
}))

const sampleDoc: DesignCanvasDocument = {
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
      html: '<!DOCTYPE html><html lang="id"><head><title>Home</title></head><body><h1>Coffee House</h1></body></html>',
      position: { x: 80, y: 80 },
      device: 'mobile',
    },
    {
      id: 'menu',
      name: 'Menu',
      width: 390,
      height: 844,
      html: '<!DOCTYPE html><html lang="id"><head><title>Menu</title></head><body><h1>Menu</h1></body></html>',
      position: { x: 582, y: 80 },
      device: 'mobile',
    },
  ],
}

const DESIGN_ART_ID = '33333333-3333-4333-8333-333333333333'
const DESIGN_VER_ID = '44444444-4444-4444-8444-444444444444'
const DESIGN_ATT_ID = '55555555-5555-4555-8555-555555555555'

function mockContainerSize(el: HTMLElement, width: number, height: number) {
  Object.defineProperty(el, 'clientWidth', { value: width, configurable: true })
  Object.defineProperty(el, 'clientHeight', {
    value: height,
    configurable: true,
  })
  el.getBoundingClientRect = () =>
    ({
      left: 0,
      top: 0,
      right: width,
      bottom: height,
      width,
      height,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect
}

describe('design canvas UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      value: 900,
      configurable: true,
    })
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
      value: 760,
      configurable: true,
    })
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('renders isolated sandboxed iframes, dot grid, frame labels, and explicit dimensions', async () => {
    render(<DesignCanvasSurface document={sampleDoc} />)

    expect(screen.getByTestId('design-dot-grid')).toBeTruthy()
    const iframes = screen.getAllByTestId('design-frame-iframe')
    expect(iframes).toHaveLength(2)
    for (const iframe of iframes) {
      expect(iframe.getAttribute('sandbox')).toBe('')
      expect(iframe.getAttribute('referrerpolicy')).toBe('no-referrer')
      expect(iframe.getAttribute('srcdoc')).toContain("script-src 'none'")
    }

    await waitFor(() => {
      expect(screen.getByTestId('design-frame-dims-home').textContent).toBe(
        '390×844',
      )
      expect(screen.getByTestId('design-frame-label-home')).toBeTruthy()
    })
  })

  it('handles frame selection, clear selection, and Escape without reloading iframes', async () => {
    const onSelectedFrameChange = vi.fn()
    render(
      <DesignCanvasSurface
        document={sampleDoc}
        onSelectedFrameChange={onSelectedFrameChange}
      />,
    )
    const surface = screen.getByTestId('design-canvas-surface')
    mockContainerSize(surface, 900, 760)
    const firstIframe = screen.getAllByTestId('design-frame-iframe')[0]
    const initialSrcDoc = firstIframe.getAttribute('srcdoc')

    await waitFor(() => {
      expect(screen.getByTestId('design-frame-label-home')).toBeTruthy()
    })
    fireEvent.click(screen.getByTestId('design-frame-label-home'))
    expect(surface.getAttribute('data-selected-frame-id')).toBe('home')
    expect(onSelectedFrameChange).toHaveBeenCalledWith('home')
    expect(screen.getAllByTestId('design-frame-iframe')[0]).toBe(firstIframe)
    expect(firstIframe.getAttribute('srcdoc')).toBe(initialSrcDoc)

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(surface.getAttribute('data-selected-frame-id')).toBe('')
    expect(onSelectedFrameChange).toHaveBeenCalledWith(null)

    fireEvent.click(screen.getByTestId('design-frame-label-home'))
    expect(surface.getAttribute('data-selected-frame-id')).toBe('home')
    fireEvent.pointerDown(surface, { clientX: 850, clientY: 20, button: 0 })
    fireEvent.pointerUp(surface)
    expect(surface.getAttribute('data-selected-frame-id')).toBe('')
  })

  it('drags a frame with zoom compensation, persists once on pointerup, and handles pointercancel', async () => {
    const onPersistLayout = vi.fn()
    render(
      <DesignCanvasSurface
        document={sampleDoc}
        layoutState={{
          frames: {},
          viewport: { zoom: 0.5, pan: { x: 0, y: 0 } },
        }}
        onPersistLayout={onPersistLayout}
      />,
    )
    const surface = screen.getByTestId('design-canvas-surface')
    const homeLabel = await screen.findByTestId('design-frame-label-home')

    fireEvent.pointerDown(homeLabel, {
      clientX: 100,
      clientY: 100,
      button: 0,
      pointerId: 1,
    })
    fireEvent.pointerMove(surface, {
      clientX: 150,
      clientY: 125,
      pointerId: 1,
    })
    expect(onPersistLayout).not.toHaveBeenCalled()
    fireEvent.pointerUp(surface, { pointerId: 1 })

    expect(onPersistLayout).toHaveBeenCalledTimes(1)
    expect(onPersistLayout).toHaveBeenCalledWith({
      frames: {
        home: { position: { x: 180, y: 130 } },
      },
    })

    onPersistLayout.mockClear()
    fireEvent.pointerDown(homeLabel, {
      clientX: 100,
      clientY: 100,
      button: 0,
      pointerId: 2,
    })
    fireEvent.pointerMove(surface, {
      clientX: 180,
      clientY: 180,
      pointerId: 2,
    })
    fireEvent.pointerCancel(surface, { pointerId: 2 })
    expect(onPersistLayout).not.toHaveBeenCalled()
  })

  it('supports Pan tool, Zoom controls, Fit view, and Arrange frames without extra controls', async () => {
    const onPersistLayout = vi.fn()
    render(
      <DesignCanvasSurface
        document={sampleDoc}
        layoutState={{
          frames: {
            home: { position: { x: 120, y: 300 } },
            menu: { position: { x: 140, y: 310 } },
          },
          viewport: { zoom: 1, pan: { x: 0, y: 0 } },
        }}
        onPersistLayout={onPersistLayout}
      />,
    )

    const toolbar = screen.getByTestId('design-canvas-toolbar')
    expect(toolbar.querySelectorAll('button')).toHaveLength(6)
    expect(screen.queryByRole('button', { name: /text tool/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /code/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /preview/i })).toBeNull()

    fireEvent.click(screen.getByTestId('design-tool-pan'))
    expect(
      screen.getByTestId('design-canvas-surface').getAttribute('data-tool-mode'),
    ).toBe('pan')
    fireEvent.click(screen.getByTestId('design-tool-select'))
    expect(
      screen.getByTestId('design-canvas-surface').getAttribute('data-tool-mode'),
    ).toBe('select')

    expect(screen.getByTestId('design-zoom-percent').textContent).toBe('100%')
    fireEvent.click(screen.getByTestId('design-zoom-out'))
    expect(screen.getByTestId('design-zoom-percent').textContent).toBe('80%')
    fireEvent.click(screen.getByTestId('design-zoom-in'))
    expect(screen.getByTestId('design-zoom-percent').textContent).toBe('100%')

    fireEvent.click(screen.getByTestId('design-tool-arrange'))
    expect(onPersistLayout).toHaveBeenCalledTimes(1)
    const callArg = onPersistLayout.mock.calls[0][0]
    expect(callArg.frames.home.position).toEqual({ x: 80, y: 80 })
    expect(callArg.frames.menu.position.x).toBeGreaterThan(80 + 390)
    expect(callArg.viewport).toBeTruthy()
  })

  it('renders a local fallback inside a frame with empty HTML without crashing the canvas', () => {
    const brokenDoc: DesignCanvasDocument = {
      ...sampleDoc,
      frames: [
        { ...sampleDoc.frames[0], html: '' },
        sampleDoc.frames[1],
      ],
    }
    render(<DesignCanvasSurface document={brokenDoc} />)
    expect(screen.getByTestId('design-frame-fallback')).toBeTruthy()
    expect(screen.getAllByTestId('design-frame-iframe')).toHaveLength(1)
  })

  it('renders compact DesignArtifactCard with persisted frame count and opens on click', () => {
    const onOpen = vi.fn()
    render(
      <DesignArtifactCard
        artifact={{
          artifactId: DESIGN_ART_ID,
          versionId: DESIGN_VER_ID,
          attachmentId: DESIGN_ATT_ID,
          generationId: '66666666-6666-4666-8666-666666666666',
          kind: 'design-canvas',
          title: 'Coffee House',
          fileName: 'coffee-house.design.json',
          fileSize: 2048,
          mimeType: DESIGN_CANVAS_MIME_TYPE,
          version: 1,
          modelId: 'model-a',
          routerModelId: 'router-a',
          designMeta: {
            frameCount: 2,
            platform: 'mobile',
            frameIds: ['home', 'menu'],
          },
        }}
        onOpen={onOpen}
      />,
    )
    expect(screen.getByTestId('design-artifact-title').textContent).toBe(
      'Coffee House',
    )
    expect(screen.getByTestId('design-artifact-frame-count').textContent).toBe(
      '2 frames',
    )
    fireEvent.click(screen.getByRole('button', { name: /buka desain coffee house/i }))
    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  it('integrates Design Canvas inside the shared ArtifactCanvas with a single header and download link', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify(sampleDoc), {
          status: 200,
          headers: { 'Content-Type': DESIGN_CANVAS_MIME_TYPE },
        }),
      ),
    )

    const summary: ArtifactSummary = {
      artifactId: DESIGN_ART_ID,
      kind: 'design-canvas',
      title: 'Coffee House',
      attachmentId: DESIGN_ATT_ID,
      fileName: 'coffee-house.design.json',
      fileSize: 2048,
      mimeType: DESIGN_CANVAS_MIME_TYPE,
      modelId: 'model-a',
      routerModelId: 'router-a',
      currentVersionId: DESIGN_VER_ID,
      currentVersion: 1,
      versionCount: 1,
      updatedAt: new Date('2026-09-01T00:00:00.000Z'),
      designMeta: {
        frameCount: 2,
        platform: 'mobile',
        frameIds: ['home', 'menu'],
      },
    }
    const detail: ArtifactDetail = {
      ...summary,
      createdAt: new Date('2026-09-01T00:00:00.000Z'),
      versions: [
        {
          versionId: DESIGN_VER_ID,
          attachmentId: DESIGN_ATT_ID,
          generationId: '66666666-6666-4666-8666-666666666666',
          title: 'Coffee House',
          fileName: 'coffee-house.design.json',
          fileSize: 2048,
          mimeType: DESIGN_CANVAS_MIME_TYPE,
          version: 1,
          modelId: 'model-a',
          routerModelId: 'router-a',
          sourceVersionId: null,
          changeSummary: 'Created artifact',
          createdAt: new Date('2026-09-01T00:00:00.000Z'),
          designMeta: summary.designMeta,
        },
      ],
    }
    const workspace: ArtifactWorkspaceState = {
      openArtifactIds: [DESIGN_ART_ID],
      activeArtifactId: DESIGN_ART_ID,
      activeVersionByArtifactId: { [DESIGN_ART_ID]: DESIGN_VER_ID },
      scrollTopByVersionKey: {},
      isArtifactPanelOpen: true,
    }

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    render(
      <QueryClientProvider client={queryClient}>
        <ArtifactCanvas
          summaries={[summary]}
          detailsByArtifactId={{ [DESIGN_ART_ID]: detail }}
          workspace={workspace}
          onSelectTab={vi.fn()}
          onVersionChange={vi.fn()}
          onCloseTab={vi.fn()}
          onClosePanel={vi.fn()}
          onBackToChat={vi.fn()}
          onCopy={vi.fn()}
          onRememberScroll={vi.fn()}
        />
      </QueryClientProvider>,
    )

    expect(screen.getAllByTestId('artifact-header')).toHaveLength(1)
    expect(screen.queryByTestId('artifact-copy')).toBeNull()
    const download = screen.getByTestId('artifact-download')
    expect(download.getAttribute('href')).toBe(
      `/api/artifacts/${DESIGN_ART_ID}/versions/${DESIGN_VER_ID}?download=1`,
    )
    expect(download.getAttribute('download')).toBe('coffee-house.zip')

    await waitFor(() => {
      expect(screen.getByTestId('design-canvas-surface')).toBeTruthy()
      expect(screen.getAllByTestId('design-frame-iframe')).toHaveLength(2)
    })
  })

  it('shows real frame progress labels in ArtifactProgress', () => {
    render(
      <ArtifactProgress
        kind="design-canvas"
        phase="generating"
        section="Checkout"
      />,
    )
    expect(screen.getByTestId('artifact-progress-text').textContent).toBe(
      'Menyusun frame Checkout...',
    )
  })

  it('pans on ordinary wheel, zooms on Ctrl+wheel, toggles Space pan outside inputs, and fits view on Fit click', async () => {
    render(
      <DesignCanvasSurface
        document={sampleDoc}
        layoutState={{
          frames: {},
          viewport: { zoom: 1, pan: { x: 0, y: 0 } },
        }}
      />,
    )
    const surface = screen.getByTestId('design-canvas-surface')
    const world = screen.getByTestId('design-canvas-world')
    mockContainerSize(surface, 800, 600)

    fireEvent.wheel(surface, { deltaX: 40, deltaY: 25, deltaMode: 0 })
    expect(world.getAttribute('style')).toContain('translate(-40px, -25px)')
    expect(screen.getByTestId('design-zoom-percent').textContent).toBe('100%')

    fireEvent.wheel(surface, {
      deltaX: 0,
      deltaY: -150,
      deltaMode: 0,
      ctrlKey: true,
      clientX: 400,
      clientY: 300,
    })
    expect(
      Number.parseInt(
        screen.getByTestId('design-zoom-percent').textContent ?? '0',
        10,
      ),
    ).toBeGreaterThan(100)

    fireEvent.keyDown(window, { code: 'Space' })
    expect(surface.getAttribute('data-tool-mode')).toBe('pan')
    fireEvent.keyUp(window, { code: 'Space' })
    expect(surface.getAttribute('data-tool-mode')).toBe('select')

    const input = document.createElement('input')
    document.body.appendChild(input)
    fireEvent.keyDown(input, { code: 'Space' })
    expect(surface.getAttribute('data-tool-mode')).toBe('select')
    document.body.removeChild(input)

    fireEvent.click(screen.getByTestId('design-zoom-fit'))
    const fitPercent = Number.parseInt(
      screen.getByTestId('design-zoom-percent').textContent ?? '0',
      10,
    )
    expect(fitPercent).toBeGreaterThan(10)
    expect(fitPercent).toBeLessThan(100)
  })

  it('waits for layoutStateReady so a late-arriving saved viewport is restored cleanly', async () => {
    const { rerender } = render(
      <DesignCanvasSurface
        document={sampleDoc}
        layoutState={undefined}
        layoutStateReady={false}
      />,
    )
    const surface = screen.getByTestId('design-canvas-surface')
    mockContainerSize(surface, 800, 600)

    rerender(
      <DesignCanvasSurface
        document={sampleDoc}
        layoutStateReady={true}
        layoutState={{
          frames: { home: { position: { x: 150, y: 120 } } },
          viewport: { zoom: 0.65, pan: { x: 42, y: 18 } },
        }}
      />,
    )

    await waitFor(() => {
      expect(screen.getByTestId('design-zoom-percent').textContent).toBe('65%')
      expect(
        screen.getByTestId('design-canvas-world').getAttribute('style'),
      ).toContain('translate(42px, 18px) scale(0.65)')
    })
  })

  it('shows an error alert and rolls back frame position when persisting drag or arrange fails', async () => {
    const onPersistLayout = vi.fn(async () => {
      throw new Error('network error')
    })
    render(
      <DesignCanvasSurface
        document={sampleDoc}
        layoutState={{
          frames: {},
          viewport: { zoom: 1, pan: { x: 0, y: 0 } },
        }}
        onPersistLayout={onPersistLayout}
      />,
    )
    const surface = screen.getByTestId('design-canvas-surface')
    const homeLabel = await screen.findByTestId('design-frame-label-home')
    const homeFrame = screen
      .getAllByTestId('design-frame')
      .find((el) => el.getAttribute('data-frame-id') === 'home')
    expect(homeFrame?.getAttribute('style')).toContain('left: 80px')

    fireEvent.pointerDown(homeLabel, {
      clientX: 100,
      clientY: 100,
      button: 0,
      pointerId: 7,
    })
    fireEvent.pointerMove(surface, {
      clientX: 190,
      clientY: 160,
      pointerId: 7,
    })
    fireEvent.pointerUp(surface, { pointerId: 7 })

    await waitFor(() => {
      expect(screen.getByTestId('design-layout-error')).toBeTruthy()
      expect(homeFrame?.getAttribute('style')).toContain('left: 80px')
    })

    fireEvent.click(
      screen.getByRole('button', { name: /tutup pesan kesalahan/i }),
    )
    expect(screen.queryByTestId('design-layout-error')).toBeNull()

    fireEvent.click(screen.getByTestId('design-tool-arrange'))
    await waitFor(() => {
      expect(screen.getByTestId('design-layout-error')).toBeTruthy()
      expect(homeFrame?.getAttribute('style')).toContain('left: 80px')
      expect(screen.getByTestId('design-zoom-percent').textContent).toBe('100%')
    })
  })

  it('wires Expand toggle and preserves loaded document across close and reopen without extra fetch', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify(sampleDoc), {
          status: 200,
          headers: { 'Content-Type': DESIGN_CANVAS_MIME_TYPE },
        }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const summary: ArtifactSummary = {
      artifactId: DESIGN_ART_ID,
      kind: 'design-canvas',
      title: 'Coffee House',
      attachmentId: DESIGN_ATT_ID,
      fileName: 'coffee-house.design.json',
      fileSize: 2048,
      mimeType: DESIGN_CANVAS_MIME_TYPE,
      modelId: 'model-a',
      routerModelId: 'router-a',
      currentVersionId: DESIGN_VER_ID,
      currentVersion: 1,
      versionCount: 1,
      updatedAt: new Date('2026-09-01T00:00:00.000Z'),
      designMeta: {
        frameCount: 2,
        platform: 'mobile',
        frameIds: ['home', 'menu'],
      },
    }
    const detail: ArtifactDetail = {
      ...summary,
      createdAt: new Date('2026-09-01T00:00:00.000Z'),
      versions: [
        {
          versionId: DESIGN_VER_ID,
          attachmentId: DESIGN_ATT_ID,
          generationId: '66666666-6666-4666-8666-666666666666',
          title: 'Coffee House',
          fileName: 'coffee-house.design.json',
          fileSize: 2048,
          mimeType: DESIGN_CANVAS_MIME_TYPE,
          version: 1,
          modelId: 'model-a',
          routerModelId: 'router-a',
          sourceVersionId: null,
          changeSummary: 'Created artifact',
          createdAt: new Date('2026-09-01T00:00:00.000Z'),
          designMeta: summary.designMeta,
        },
      ],
    }
    const openState: ArtifactWorkspaceState = {
      openArtifactIds: [DESIGN_ART_ID],
      activeArtifactId: DESIGN_ART_ID,
      activeVersionByArtifactId: { [DESIGN_ART_ID]: DESIGN_VER_ID },
      scrollTopByVersionKey: {},
      isArtifactPanelOpen: true,
    }
    const closedState: ArtifactWorkspaceState = {
      ...openState,
      isArtifactPanelOpen: false,
    }
    const onToggleExpanded = vi.fn()
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <ArtifactCanvas
          summaries={[summary]}
          detailsByArtifactId={{ [DESIGN_ART_ID]: detail }}
          workspace={openState}
          expanded={false}
          onToggleExpanded={onToggleExpanded}
          onSelectTab={vi.fn()}
          onVersionChange={vi.fn()}
          onCloseTab={vi.fn()}
          onClosePanel={vi.fn()}
          onBackToChat={vi.fn()}
          onCopy={vi.fn()}
          onRememberScroll={vi.fn()}
        />
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('design-canvas-surface')).toBeTruthy()
    })
    fireEvent.click(screen.getByRole('button', { name: /expand artifact panel/i }))
    expect(onToggleExpanded).toHaveBeenCalledTimes(1)

    rerender(
      <QueryClientProvider client={queryClient}>
        <ArtifactCanvas
          summaries={[summary]}
          detailsByArtifactId={{ [DESIGN_ART_ID]: detail }}
          workspace={closedState}
          expanded={false}
          onToggleExpanded={onToggleExpanded}
          onSelectTab={vi.fn()}
          onVersionChange={vi.fn()}
          onCloseTab={vi.fn()}
          onClosePanel={vi.fn()}
          onBackToChat={vi.fn()}
          onCopy={vi.fn()}
          onRememberScroll={vi.fn()}
        />
      </QueryClientProvider>,
    )
    expect(screen.getByTestId('artifact-canvas-empty')).toBeTruthy()

    rerender(
      <QueryClientProvider client={queryClient}>
        <ArtifactCanvas
          summaries={[summary]}
          detailsByArtifactId={{ [DESIGN_ART_ID]: detail }}
          workspace={openState}
          expanded={false}
          onToggleExpanded={onToggleExpanded}
          onSelectTab={vi.fn()}
          onVersionChange={vi.fn()}
          onCloseTab={vi.fn()}
          onClosePanel={vi.fn()}
          onBackToChat={vi.fn()}
          onCopy={vi.fn()}
          onRememberScroll={vi.fn()}
        />
      </QueryClientProvider>,
    )
    await waitFor(() => {
      expect(screen.getByTestId('design-canvas-surface')).toBeTruthy()
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('rolls back only the rejected frame when another frame is dragged concurrently', async () => {
    let rejectHome: ((err: Error) => void) | undefined
    const onPersistLayout = vi.fn((patch: { frames?: Record<string, unknown> }) => {
      if (patch.frames && 'home' in patch.frames) {
        return new Promise<void>((_resolve, reject) => {
          rejectHome = reject
        })
      }
      return Promise.resolve()
    })

    render(
      <DesignCanvasSurface
        document={sampleDoc}
        layoutState={{
          frames: {},
          viewport: { zoom: 1, pan: { x: 0, y: 0 } },
        }}
        onPersistLayout={onPersistLayout}
      />,
    )
    const surface = screen.getByTestId('design-canvas-surface')
    const homeLabel = await screen.findByTestId('design-frame-label-home')
    const menuLabel = await screen.findByTestId('design-frame-label-menu')
    const homeFrame = screen
      .getAllByTestId('design-frame')
      .find((el) => el.getAttribute('data-frame-id') === 'home')
    const menuFrame = screen
      .getAllByTestId('design-frame')
      .find((el) => el.getAttribute('data-frame-id') === 'menu')

    fireEvent.pointerDown(homeLabel, {
      clientX: 100,
      clientY: 100,
      button: 0,
      pointerId: 10,
    })
    fireEvent.pointerMove(surface, {
      clientX: 180,
      clientY: 120,
      pointerId: 10,
    })
    fireEvent.pointerUp(surface, { pointerId: 10 })

    fireEvent.pointerDown(menuLabel, {
      clientX: 600,
      clientY: 100,
      button: 0,
      pointerId: 11,
    })
    fireEvent.pointerMove(surface, {
      clientX: 660,
      clientY: 140,
      pointerId: 11,
    })
    fireEvent.pointerUp(surface, { pointerId: 11 })

    expect(homeFrame?.getAttribute('style')).toContain('left: 160px')
    expect(menuFrame?.getAttribute('style')).toContain('left: 642px')

    rejectHome?.(new Error('home save failed'))

    await waitFor(() => {
      expect(screen.getByTestId('design-layout-error')).toBeTruthy()
      expect(homeFrame?.getAttribute('style')).toContain('left: 80px')
      expect(menuFrame?.getAttribute('style')).toContain('left: 642px')
    })
  })

  it('restores dirty viewport tracking when arrange persistence fails', async () => {
    const onPersistLayout = vi.fn(
      async (patch: { frames?: Record<string, unknown> }) => {
        if (patch.frames) throw new Error('arrange failed')
      },
    )

    const { unmount } = render(
      <DesignCanvasSurface
        document={sampleDoc}
        layoutState={{
          frames: {},
          viewport: { zoom: 1, pan: { x: 0, y: 0 } },
        }}
        onPersistLayout={onPersistLayout}
      />,
    )

    fireEvent.click(screen.getByTestId('design-zoom-out'))
    expect(screen.getByTestId('design-zoom-percent').textContent).toBe('80%')

    fireEvent.click(screen.getByTestId('design-tool-arrange'))
    await waitFor(() => {
      expect(screen.getByTestId('design-layout-error')).toBeTruthy()
      expect(screen.getByTestId('design-zoom-percent').textContent).toBe('80%')
    })

    onPersistLayout.mockClear()
    unmount()
    expect(onPersistLayout).toHaveBeenCalledTimes(1)
    expect(onPersistLayout.mock.calls[0][0].viewport?.zoom).toBeCloseTo(0.8, 3)
  })
})
