// Ported from open-ai-canvas @ 39b8116d (MIT).
// Copyright (c) 2026 ddcat and Open AI Canvas contributors.
// Source and integration changes: docs/agent-source-port.md.
import { Streamdown, type Components } from 'streamdown'
import { memo } from 'react'
import { AiMessageCodeBlock } from '@/pages/agent/components/conversation/ai-message-code-block'

import './ai-message-markdown.css'

type AIMessageMarkdownProps = {
  children: string
  isStreaming?: boolean
  streamingAnimation?: 'word' | 'char' | 'none'
  className?: string
  /** 仅覆盖当前调用方需要定制的 Markdown 渲染器，默认渲染行为保持不变。 */
  components?: Pick<Components, 'a'>
}

function buildComponents(
  isStreaming: boolean,
): Pick<
  Components,
  | 'h1'
  | 'h2'
  | 'h3'
  | 'h4'
  | 'p'
  | 'ul'
  | 'ol'
  | 'li'
  | 'blockquote'
  | 'code'
  | 'a'
  | 'hr'
  | 'table'
  | 'th'
  | 'td'
  | 'input'
  | 'pre'
  | 'strong'
> {
  return {
    strong: ({ children }) => <strong>{children}</strong>,
    h1: ({ children, ...props }) => (
      <h2 {...props} className="ai-message-markdown-heading ai-message-markdown-heading-1">
        {children}
      </h2>
    ),
    h2: ({ children, ...props }) => (
      <h3 {...props} className="ai-message-markdown-heading ai-message-markdown-heading-2">
        {children}
      </h3>
    ),
    h3: ({ children, ...props }) => (
      <h4 {...props} className="ai-message-markdown-heading ai-message-markdown-heading-3">
        {children}
      </h4>
    ),
    h4: ({ children, ...props }) => (
      <h5 {...props} className="ai-message-markdown-heading ai-message-markdown-heading-4">
        {children}
      </h5>
    ),
    p: ({ children, ...props }) => (
      <p {...props} className="ai-message-markdown-paragraph">
        {children}
      </p>
    ),
    ul: ({ children, ...props }) => (
      <ul {...props} className="ai-message-markdown-list ai-message-markdown-list-unordered">
        {children}
      </ul>
    ),
    ol: ({ children, ...props }) => (
      <ol {...props} className="ai-message-markdown-list ai-message-markdown-list-ordered">
        {children}
      </ol>
    ),
    li: ({ children, ...props }) => (
      <li {...props} className="ai-message-markdown-list-item">
        {children}
      </li>
    ),
    blockquote: ({ children, ...props }) => (
      <blockquote {...props} className="ai-message-markdown-blockquote">
        {children}
      </blockquote>
    ),
    pre: ({ children, ...props }) => (
      <AiMessageCodeBlock isStreaming={isStreaming} {...props}>
        {children}
      </AiMessageCodeBlock>
    ),
    code: ({ children, className, ...props }) => (
      <code {...props} className={`ai-message-markdown-code ${className || ''}`.trim()}>
        {children}
      </code>
    ),
    a: ({ children, ...props }) => (
      <a {...props} className="ai-message-markdown-link" target="_blank" rel="noreferrer">
        {children}
      </a>
    ),
    hr: (props) => <hr {...props} className="ai-message-markdown-rule" />,
    table: ({ children, ...props }) => (
      <div className="ai-message-markdown-table-wrap">
        <table {...props} className="ai-message-markdown-table">
          {children}
        </table>
      </div>
    ),
    th: ({ children, ...props }) => (
      <th {...props} className="ai-message-markdown-table-cell ai-message-markdown-table-header">
        {children}
      </th>
    ),
    td: ({ children, ...props }) => (
      <td {...props} className="ai-message-markdown-table-cell">
        {children}
      </td>
    ),
    input: ({ ...props }) => <input {...props} className="ai-message-markdown-task" disabled />,
  }
}

const staticComponents = buildComponents(false)
const streamingComponents = buildComponents(true)

export const AIMessageMarkdown = memo(function AIMessageMarkdown({
  children,
  isStreaming = false,
  streamingAnimation = 'word',
  className = '',
  components,
}: AIMessageMarkdownProps) {
  if (!children.trim()) return null
  return (
    <Streamdown
      className={`ai-message-markdown ${className}`.trim()}
      mode={isStreaming ? 'streaming' : 'static'}
      dir="auto"
      isAnimating={isStreaming}
      animated={
        isStreaming && streamingAnimation !== 'none'
          ? {
              animation: 'fadeIn',
              duration: 220,
              easing: 'ease-out',
              maxBacklogMs: 100,
              sep: streamingAnimation,
              stagger: 14,
            }
          : false
      }
      parseIncompleteMarkdown
      skipHtml
      lineNumbers={false}
      controls={false}
      components={
        components
          ? { ...(isStreaming ? streamingComponents : staticComponents), ...components }
          : isStreaming
            ? streamingComponents
            : staticComponents
      }
    >
      {children}
    </Streamdown>
  )
})
