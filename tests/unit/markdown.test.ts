import { cleanup, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../src/components/chat/useModelCatalog', () => ({
  useModelCatalog: () => [],
  findCatalogEntry: () => null,
}))

import { CodeBlock, getCodeLanguage } from '../../src/components/chat/CodeBlock'
import { MarkdownContent } from '../../src/components/chat/MarkdownContent'
import { MessageList } from '../../src/components/chat/MessageList'
import { normalizeInlineMath } from '../../src/lib/chat/inline-math'

afterEach(cleanup)

describe('shared markdown renderer', () => {
  it('renders GFM tables and unchecked task items accessibly', () => {
    render(
      React.createElement(MarkdownContent, {
        text: '| Name | State |\n| --- | --- |\n| PRD | Ready |\n\n- [ ] Review',
      }),
    )

    expect(screen.getByRole('cell', { name: 'PRD' })).toBeTruthy()
    expect(screen.getByRole('checkbox')).not.toBeChecked()
  })

  it('renders unordered list with bullet list items', () => {
    const { container } = render(
      React.createElement(MarkdownContent, {
        text: '- First item\n- Second item\n- Third item',
      }),
    )
    const ul = container.querySelector('ul')
    expect(ul).toBeTruthy()
    const items = container.querySelectorAll('li')
    expect(items.length).toBe(3)
  })

  it('renders ordered list with numbered list items', () => {
    const { container } = render(
      React.createElement(MarkdownContent, {
        text: '1. Step one\n2. Step two\n3. Step three',
      }),
    )
    const ol = container.querySelector('ol')
    expect(ol).toBeTruthy()
    const items = container.querySelectorAll('li')
    expect(items.length).toBe(3)
  })

  it('renders nested lists preserving hierarchical list structure', () => {
    const { container } = render(
      React.createElement(MarkdownContent, {
        text: '- Parent 1\n  - Child 1A\n  - Child 1B\n- Parent 2',
      }),
    )
    const lists = container.querySelectorAll('ul')
    expect(lists.length).toBe(2)
    const innerUl = container.querySelector('li > ul')
    expect(innerUl).toBeTruthy()
  })
})

describe('markdown math', () => {
  it('renders inline and block math as MathML instead of raw TeX', () => {
    const { container } = render(
      React.createElement(MarkdownContent, {
        text: 'Inline $$x^2 + \\frac{a}{b}$$ text.\n\n$$\n\\int_0^1 x\\,dx\n$$',
      }),
    )

    expect(container.querySelectorAll('math').length).toBe(2)
    expect(container.querySelector('code')).toBeNull()
  })

  it('renders math inside table cells and fenced math blocks', () => {
    const { container } = render(
      React.createElement(MarkdownContent, {
        text: '| Value |\n| --- |\n| $$a^2$$ |\n\n```math\nb^2\n```',
      }),
    )

    expect(screen.getAllByRole('cell').length).toBeGreaterThan(0)
    expect(container.querySelectorAll('math').length).toBe(2)
  })

  it('keeps single-dollar currency as literal text', () => {
    const { container } = render(
      React.createElement(MarkdownContent, {
        text: 'Harga $5 dan $10, rentang $5-$10.',
      }),
    )

    expect(container.querySelector('math')).toBeNull()
    expect(container.textContent ?? '').toContain('$5 dan $10')
    expect(container.textContent ?? '').toContain('$5-$10')
  })

  it('renders guarded single-dollar inline math without touching currency or code', () => {
    const { container } = render(
      React.createElement(MarkdownContent, {
        text: [
          'Rumus $O(\\log n)$ dan $\\frac{a}{b}$ inline.',
          '',
          'Harga $5 dan $10, total $15 saja.',
          '',
          'Kode `$x^2$` tetap literal.',
          '',
          '```ts',
          'const p = $x$ + $y$',
          '```',
        ].join('\n'),
      }),
    )

    expect(container.querySelectorAll('math').length).toBe(2)
    expect(container.textContent ?? '').toContain('$5 dan $10')
    expect(container.textContent ?? '').toContain('$x^2$')
    expect(container.textContent ?? '').toContain('$x$ + $y$')
  })

  it('normalizes nested delimiters inside math spans and keeps display math inside list items and blockquotes', () => {
    const { container } = render(
      React.createElement(MarkdownContent, {
        text: [
          '$$a \\(b\\) c$$',
          '',
          '- \\[E=mc^2\\]',
          '',
          '> \\[a^2+b^2=c^2\\]',
        ].join('\n'),
      }),
    )

    expect(container.querySelectorAll('math').length).toBe(3)
    expect(container.querySelector('.katex-error')).toBeNull()
    expect(container.textContent ?? '').not.toContain('\\(b\\)')
    expect(container.querySelectorAll('ul li').length).toBe(1)
    expect(container.querySelectorAll('blockquote').length).toBe(1)
  })

  it('is idempotent and leaves text without delimiters untouched', () => {
    const source = [
      'Inline \\(x^2\\) dan $O(n)$ dan $$y$$.',
      '',
      'Harga $5 dan $10.',
    ].join('\n')
    const once = normalizeInlineMath(source)
    expect(normalizeInlineMath(once)).toBe(once)
    const plain = 'Tanpa delimiter sama sekali.'
    expect(normalizeInlineMath(plain)).toBe(plain)
  })

  it('renders LaTeX paren and bracket delimiters without touching code', () => {
    const { container } = render(
      React.createElement(MarkdownContent, {
        text: [
          'Inline \\(O(\\log n)\\) dan $$x^2$$.',
          '',
          '\\[E=mc^2\\]',
          '',
          'Kode `$x$` dan `\\(y\\)` tetap literal.',
          '',
          '```js',
          'const p = $x$ + \\(y\\)',
          '```',
        ].join('\n'),
      }),
    )

    expect(container.querySelectorAll('math').length).toBe(3)
    expect(container.textContent ?? '').not.toContain('\\(O(')
    expect(container.textContent ?? '').not.toContain('\\[E=mc^2\\]')
    expect(container.textContent ?? '').toContain('$x$')
    expect(container.textContent ?? '').toContain('\\(y\\)')
    expect(container.textContent ?? '').toContain('const p = $x$ + \\(y\\)')
  })

  it('renders multi-line bracket display math emitted by models', () => {
    const { container } = render(
      React.createElement(MarkdownContent, {
        text: [
          'Akar-akarnya adalah',
          '',
          '\\[',
          'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}.',
          '\\]',
          '',
          'Selesai.',
        ].join('\n'),
      }),
    )

    const text = container.textContent ?? ''
    expect(text).not.toContain('\\[')
    expect(text).not.toContain('\\]')
    expect(text).toContain('Selesai.')
    expect(container.querySelectorAll('.katex').length).toBe(1)
    expect(container.querySelector('.katex-display')).toBeTruthy()
  })

  it('does not turn untrusted math commands into links', () => {
    const { container } = render(
      React.createElement(MarkdownContent, {
        text: '$$\\href{javascript:alert(1)}{klik}$$',
      }),
    )

    expect(container.querySelector('a')).toBeNull()
    expect(container.querySelector('math')).toBeTruthy()
  })

  it('keeps rendered list items mounted while text streams in', () => {
    const { container, rerender } = render(
      React.createElement(MarkdownContent, { text: '- first\n- second' }),
    )
    const firstItem = container.querySelector('li')

    rerender(
      React.createElement(MarkdownContent, {
        text: '- first\n- second\n- third\n\nPartial **bold',
      }),
    )

    expect(container.querySelector('li')).toBe(firstItem)
    expect(container.textContent ?? '').toContain('Partial')
  })

  it('renders unclosed math and fenced blocks while streaming', () => {
    const { container } = render(
      React.createElement(MarkdownContent, {
        text: 'Sedang menulis:\n\n```ts\nconst a = 1\n\n$$\\frac{1',
      }),
    )

    expect(container.querySelector('pre')).toBeTruthy()
    expect(container.textContent ?? '').toContain('const a = 1')
  })
})

describe('markdown code block', () => {
  it('renders copy button', () => {
    render(React.createElement(CodeBlock, null, 'const x=1'))
    const btn = screen.getByTestId('codeblock-copy')
    expect(btn).toBeTruthy()
    expect(btn.textContent?.toLowerCase()).toContain('salin')
  })
  it('renders code content', () => {
    render(React.createElement(CodeBlock, null, 'const hello = "world"'))
    const code = screen.getByText(/const hello/)
    expect(code).toBeTruthy()
  })
  it('reads the fence language for the code block label', () => {
    expect(getCodeLanguage('hljs language-typescript')).toBe('typescript')
    expect(getCodeLanguage('language-c++')).toBe('c++')
    expect(getCodeLanguage('hljs')).toBeNull()
    expect(getCodeLanguage(undefined)).toBeNull()
  })
  it('renders fenced code blocks without leaking React node tokens', () => {
    const content = [
      'Penjelasan singkat.',
      '',
      '```txt',
      'sample line 1',
      'sample line 2',
      '```',
      '',
      'Penutup.',
    ].join('\n')
    render(
      React.createElement(MessageList, {
        messages: [{ id: '1', role: 'assistant', content, modelId: 'auto' }],
      }),
    )
    expect(screen.getByText(/sample line 1/)).toBeTruthy()
    expect(screen.getByText(/sample line 2/)).toBeTruthy()
    expect(document.body.textContent ?? '').not.toContain('[object Object]')
  })
})
