import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ArtifactHeader } from '../../src/components/artifacts/ArtifactHeader'
import DesignCanvasPreview from '../../src/components/artifacts/design/DesignCanvasPreview'
import { Composer } from '../../src/components/chat/Composer'
import type { ArtifactSummary } from '../../src/lib/artifacts/contracts'
import type { DesignFrame } from '../../src/lib/design/contracts'

vi.mock('../../src/components/artifacts/design/DesignCodeEditor', () => ({
  default: ({
    selectedId,
    frames,
    drafts,
    onChange,
    readOnly,
  }: {
    selectedId: string
    frames: DesignFrame[]
    drafts: Record<string, string>
    onChange: (id: string, value: string) => void
    readOnly: boolean
  }) => (
    <textarea
      aria-label="Mock source input"
      readOnly={readOnly}
      value={
        drafts[selectedId] ??
        frames.find((frame) => frame.id === selectedId)?.html ??
        ''
      }
      onChange={(event) => onChange(selectedId, event.target.value)}
    />
  ),
}))
vi.mock('../../src/components/chat/useModelCatalog', async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import('../../src/components/chat/useModelCatalog')
    >()
  return { ...actual, useModelCatalog: () => [] }
})

const artifactId = '10000000-0000-4000-8000-000000000001'
const versionId = '20000000-0000-4000-8000-000000000001'
const html = (name: string) =>
  `<!DOCTYPE html><html><head></head><body><h1>${name}</h1></body></html>`
const frames = ['home', 'menu'].map((id, index) => ({
  id,
  name: id,
  html: html(id),
  width: 390,
  height: 844,
  position: { x: index * 502, y: 0 },
}))
const doc = {
  schemaVersion: 1,
  kind: 'design-canvas',
  title: 'Coffee',
  platform: 'mobile',
  frames,
}
const summary: ArtifactSummary = {
  artifactId,
  currentVersionId: versionId,
  currentVersion: 1,
  versionCount: 1,
  kind: 'design-canvas',
  title: 'Coffee',
  attachmentId: '30000000-0000-4000-8000-000000000001',
  fileName: 'coffee.design.json',
  fileSize: 1000,
  mimeType: 'application/vnd.zonallm.design+json',
  modelId: 'model',
  routerModelId: 'router/model',
  updatedAt: new Date(),
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
describe('design workspace edit lifecycle', () => {
  it('routes accessible Canvas and Code controls through the shared header', () => {
    const change = vi.fn()
    render(
      <ArtifactHeader
        summary={summary}
        activeVersionId={versionId}
        versions={[]}
        source={undefined}
        onVersionChange={vi.fn()}
        onCopy={vi.fn()}
        designMode="canvas"
        onDesignModeChange={change}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Code' }))
    expect(change).toHaveBeenCalledWith('code')
    fireEvent.click(screen.getByRole('button', { name: 'Canvas' }))
    expect(change).toHaveBeenCalledWith('canvas')
  })
  it('preserves source draft and selected frame across file and mode changes, including save failure', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json(doc)),
    )
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    const onSave = vi.fn(async () => {
      throw new Error('Save failed')
    })
    const onContextChange = vi.fn()
    const onDirtyChange = vi.fn()
    const workspace = (mode: 'canvas' | 'code') => (
      <QueryClientProvider client={client}>
        <DesignCanvasPreview
          artifactId={artifactId}
          versionId={versionId}
          mode={mode}
          onSave={onSave}
          onContextChange={onContextChange}
          onDirtyChange={onDirtyChange}
        />
      </QueryClientProvider>
    )
    const { rerender } = render(workspace('code'))
    await screen.findByRole('textbox', { name: 'Mock source input' })
    fireEvent.click(screen.getByRole('button', { name: '02-menu.html' }))
    const input = screen.getByRole('textbox', {
      name: 'Mock source input',
    }) as HTMLTextAreaElement
    const edited = html('edited menu')
    fireEvent.change(input, { target: { value: edited } })
    fireEvent.click(screen.getByRole('button', { name: '01-home.html' }))
    expect(input.value).toBe(html('home'))
    fireEvent.click(screen.getByRole('button', { name: /02-menu.html/ }))
    expect(input.value).toBe(edited)
    rerender(workspace('canvas'))
    rerender(workspace('code'))
    expect(input.value).toBe(edited)
    expect(onContextChange).toHaveBeenLastCalledWith({
      artifactId,
      versionId,
      frameId: 'menu',
      frameName: 'menu',
    })
    fireEvent.click(screen.getByRole('button', { name: 'Simpan perubahan' }))
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({
        artifactId,
        versionId,
        expectedCurrentVersionId: versionId,
        edits: [{ frameId: 'menu', html: edited }],
      }),
    )
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe('Save failed'),
    )
    expect(input.value).toBe(edited)
    fireEvent.click(screen.getByRole('button', { name: 'Batalkan draft' }))
    expect(input.value).toBe(html('menu'))
    await waitFor(() => expect(onDirtyChange).toHaveBeenLastCalledWith(false))
  })
  it('sends typed selected-frame context and blocks conflicting unsaved revisions', () => {
    const onSend = vi.fn()
    const onRemove = vi.fn()
    const props = {
      onSend,
      designContext: {
        artifactId,
        versionId,
        frameId: 'menu',
        frameName: 'Menu',
      },
      onRemoveDesignContext: onRemove,
    }
    const { rerender } = render(<Composer {...props} designDraftPending />)
    const input = screen.getByTestId('composer-input')
    fireEvent.change(input, { target: { value: 'Change background' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onSend).not.toHaveBeenCalled()
    rerender(<Composer {...props} />)
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onSend).toHaveBeenCalledWith(
      'Change background',
      expect.any(String),
      expect.any(String),
      [],
      false,
      [{ artifactId, versionId, frameId: 'menu', mode: 'revise' }],
    )
    fireEvent.click(screen.getByRole('button', { name: 'Hapus konteks frame' }))
    expect(onRemove).toHaveBeenCalledOnce()
  })
  it('renders processing state only on affected frames while keeping unrelated frames visible', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json(doc)),
    )
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    render(
      <QueryClientProvider client={client}>
        <DesignCanvasPreview
          artifactId={artifactId}
          versionId={versionId}
          mode="canvas"
          processingFrameIds={['menu']}
        />
      </QueryClientProvider>,
    )
    const renderedFrames = await screen.findAllByTestId('design-frame')
    expect(renderedFrames).toHaveLength(2)
    const homeFrame = renderedFrames.find(
      (el) => el.getAttribute('data-frame-id') === 'home',
    )
    const menuFrame = renderedFrames.find(
      (el) => el.getAttribute('data-frame-id') === 'menu',
    )
    expect(homeFrame?.textContent).not.toContain('Memproses frame...')
    expect(menuFrame?.textContent).toContain('Memproses frame...')
  })
})
