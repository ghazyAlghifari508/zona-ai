import type { ReactNode } from 'react'
import { extractRawText } from '@/lib/chat/syntax-highlight'
import { CopyButton } from './CopyButton'

export interface CodeBlockProps {
  children: ReactNode
  className?: string
  rawCode?: string
}

export function getCodeLanguage(className?: string): string | null {
  const match = className?.match(/(?:^|\s)language-([\w+#.-]+)/)
  return match?.[1] ?? null
}

export function CodeBlock({ children, className, rawCode }: CodeBlockProps) {
  const codeContent = rawCode ?? extractRawText(children)
  const language = getCodeLanguage(className)

  return (
    <div className="chat-code-block">
      <div className="chat-code-head">
        <span className="chat-code-lang" data-testid="codeblock-language">
          {language}
        </span>
        <CopyButton
          content={codeContent}
          label
          testId="codeblock-copy"
          className="min-h-0 px-1.5 py-0.5"
        />
      </div>
      <pre className="chat-code-pre">
        <code className={className}>{children}</code>
      </pre>
    </div>
  )
}
