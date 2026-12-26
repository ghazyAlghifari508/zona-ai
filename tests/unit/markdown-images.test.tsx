import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MarkdownContent } from '../../src/components/chat/MarkdownContent'
import { isAllowedImageSrc } from '../../src/lib/chat/image-policy'

vi.mock('../../src/components/chat/useModelCatalog', () => ({
  useModelCatalog: () => [],
  findCatalogEntry: () => null,
}))

afterEach(cleanup)

describe('image source policy', () => {
  it('allows absolute http and https sources on public hosts', () => {
    expect(isAllowedImageSrc('https://example.com/diagram.png')).toBe(true)
    expect(isAllowedImageSrc('http://cdn.example.org/a/b.svg')).toBe(true)
    expect(isAllowedImageSrc('https://upload.wikimedia.org/x.png')).toBe(true)
  })

  it('rejects non-http schemes and relative sources', () => {
    expect(isAllowedImageSrc('javascript:alert(1)')).toBe(false)
    expect(isAllowedImageSrc('data:image/png;base64,AAAA')).toBe(false)
    expect(isAllowedImageSrc('file:///etc/passwd')).toBe(false)
    expect(isAllowedImageSrc('/assets/local.png')).toBe(false)
    expect(isAllowedImageSrc('assets/local.png')).toBe(false)
    expect(isAllowedImageSrc('')).toBe(false)
    expect(isAllowedImageSrc(undefined)).toBe(false)
  })

  it('rejects internal and loopback hosts', () => {
    for (const src of [
      'http://localhost/a.png',
      'http://127.0.0.1/a.png',
      'http://0.0.0.0/a.png',
      'http://10.1.2.3/a.png',
      'http://172.16.0.9/a.png',
      'http://172.31.255.1/a.png',
      'http://192.168.1.20/a.png',
      'http://169.254.169.254/latest/meta-data',
      'http://[::1]/a.png',
      'http://metadata.google.internal/a.png',
      'http://printer.local/a.png',
    ]) {
      expect(isAllowedImageSrc(src)).toBe(false)
    }
  })

  it('allows public hosts that merely start with a private range prefix', () => {
    expect(isAllowedImageSrc('https://172.32.0.1.example.com/a.png')).toBe(true)
  })
})

describe('markdown image rendering', () => {
  it('degrades a rejected image source to an inline note with alt text', () => {
    render(
      React.createElement(MarkdownContent, {
        text: '![Diagram alur](http://localhost/internal/diagram.png)',
      }),
    )
    const note = screen.getByTestId('unavailable-image')
    expect(note.textContent ?? '').toContain('Diagram alur')
    expect(document.querySelector('img')).toBeNull()
  })

  it('renders an allowed image source as a responsive image', () => {
    render(
      React.createElement(MarkdownContent, {
        text: '![Bagan](https://example.com/bagan.png)',
      }),
    )
    const img = document.querySelector('img')
    expect(img?.getAttribute('src')).toBe('https://example.com/bagan.png')
    expect(img?.getAttribute('alt')).toBe('Bagan')
    expect(img?.className ?? '').toContain('max-w-full')
  })

  it('falls back when the remote image fails to load', () => {
    render(
      React.createElement(MarkdownContent, {
        text: '![Foto](https://example.com/missing.png)',
      }),
    )
    const img = document.querySelector('img')
    expect(img).toBeTruthy()
    if (img) fireEvent.error(img)
    expect(screen.getByTestId('unavailable-image').textContent ?? '').toContain(
      'Foto',
    )
  })
})
