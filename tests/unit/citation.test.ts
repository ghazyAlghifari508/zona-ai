/**
 * @vitest-environment jsdom
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import {
  type CitationSource,
  SourcePreviews,
} from '../../src/components/chat/SourcePreviews'

const mockSources: CitationSource[] = [
  {
    url: 'https://tanstack.com/start/latest',
    title: 'TanStack Start Docs',
    snippet: 'Full-stack routing and streaming.',
    position: 0,
    score: 0.95,
  },
  {
    url: 'https://nextjs.org/docs',
    title: 'Next.js Documentation',
    snippet: 'App Router and server components.',
    position: 1,
    score: 0.9,
  },
  {
    url: 'https://react.dev/learn',
    title: 'React Documentation',
    snippet: 'Learn React fundamentals.',
    position: 2,
    score: 0.88,
  },
  {
    url: 'https://svelte.dev/docs',
    title: 'Svelte Docs',
    snippet: 'Cybernetically enhanced web apps.',
    position: 3,
    score: 0.82,
  },
  {
    url: 'https://vuejs.org/guide',
    title: 'Vue Guide',
    snippet: 'Progressive JavaScript framework.',
    position: 4,
    score: 0.8,
  },
]

describe('SourcePreviews', () => {
  afterEach(() => cleanup())

  it('renders representative sources safely and computes accurate extra count', () => {
    render(createElement(SourcePreviews, { sources: mockSources }))
    expect(screen.getByTestId('source-preview-0')).toHaveAttribute(
      'href',
      'https://tanstack.com/start/latest',
    )
    expect(screen.getByTestId('source-preview-0')).toHaveAttribute(
      'target',
      '_blank',
    )
    expect(screen.getByTestId('source-preview-0')).toHaveAttribute(
      'rel',
      'noopener noreferrer',
    )
    expect(screen.getByTestId('source-preview-2')).toBeInTheDocument()
    expect(screen.queryByTestId('source-preview-3')).not.toBeInTheDocument()
    expect(screen.getByTestId('sources-more-trigger')).toHaveTextContent(
      '+2 sumber lainnya',
    )
  })

  it('opens accessible complete source list dialog and closes on Escape', () => {
    render(createElement(SourcePreviews, { sources: mockSources }))
    fireEvent.click(screen.getByTestId('sources-more-trigger'))
    const dialog = screen.getByTestId('sources-dialog')
    expect(dialog).toBeInTheDocument()
    expect(dialog).toHaveTextContent('Semua sumber (5)')
    expect(screen.getByTestId('source-list-item-4')).toHaveAttribute(
      'href',
      'https://vuejs.org/guide',
    )
    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(screen.queryByTestId('sources-dialog')).not.toBeInTheDocument()
  })

  it('limits visible sources to 2 in compact Compare Mode layout', () => {
    render(
      createElement(SourcePreviews, { sources: mockSources, compact: true }),
    )
    expect(screen.getByTestId('source-preview-0')).toBeInTheDocument()
    expect(screen.getByTestId('source-preview-1')).toBeInTheDocument()
    expect(screen.queryByTestId('source-preview-2')).not.toBeInTheDocument()
    expect(screen.getByTestId('sources-more-trigger')).toHaveTextContent(
      '+3 sumber lainnya',
    )
  })

  it('filters unsafe URL schemes and deduplicates equivalent URLs', () => {
    const mixed: CitationSource[] = [
      {
        url: 'javascript:alert(1)',
        title: 'XSS',
        snippet: 'bad',
        position: 0,
      },
      {
        url: 'https://www.example.com/guide/',
        title: 'Example Guide',
        snippet: 'clean',
        position: 1,
      },
      {
        url: 'https://example.com/guide',
        title: 'Example Guide Duplicate',
        snippet: 'dup',
        position: 2,
      },
    ]
    render(createElement(SourcePreviews, { sources: mixed }))
    expect(screen.getByTestId('source-preview-1')).toHaveAttribute(
      'href',
      'https://www.example.com/guide/',
    )
    expect(screen.queryByText('XSS')).not.toBeInTheDocument()
    expect(screen.queryByTestId('sources-more-trigger')).not.toBeInTheDocument()
  })

  it('renders nothing when no valid sources exist', () => {
    const { container } = render(createElement(SourcePreviews, { sources: [] }))
    expect(container.innerHTML).toBe('')
  })
})
