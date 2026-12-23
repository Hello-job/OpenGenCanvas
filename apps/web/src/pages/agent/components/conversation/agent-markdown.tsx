import { useMemo } from 'react'
import { FileText } from 'lucide-react'
import { Streamdown, defaultRemarkPlugins, type Components } from 'streamdown'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import { conversationMessages as copy } from '@/i18n/messages/conversation-text'
import { canvasMentions, nodeFromHref, nodeHref } from '../../utils/markdown-references'
import { MessageCode } from './message-code'
import './message-markdown.css'

type MarkdownProps = {
  children: string
  streaming?: boolean
  nodes?: CanvasNode[]
  onFocusNode?: (id: string) => void
}

const remark = Object.values(defaultRemarkPlugins)
const elements = {
  h1: 'h2',
  h2: 'h3',
  h3: 'h4',
  h4: 'h5',
  h5: 'h6',
  h6: 'h6',
  p: 'p',
  strong: 'strong',
  blockquote: 'blockquote',
  ul: 'ul',
  ol: 'ol',
  li: 'li',
  code: 'code',
  inlineCode: ({ children }) => <code>{children}</code>,
  hr: 'hr',
  th: 'th',
  td: 'td',
  tr: 'tr',
  thead: 'thead',
  tbody: 'tbody',
  input: ({ checked }) => <input type="checkbox" disabled checked={!!checked} />,
  table: ({ children }) => (
    <div className="my-3 overflow-x-auto">
      <table className="w-full text-left">{children}</table>
    </div>
  ),
} satisfies Components

function NodeMention({
  node,
  focus,
  href,
}: {
  node: CanvasNode
  focus: (id: string) => void
  href: string
}) {
  const result = node.data.result
  const title = node.name || copy.node
  return (
    <a
      href={href}
      data-agent-node-id={node.id}
      title={title}
      onClick={(event) => {
        event.preventDefault()
        focus(node.id)
      }}
      className="mx-1 my-px inline-flex min-h-8 max-w-[min(100%,300px)] items-center gap-2 rounded-lg border border-contrast/25 bg-contrast/[0.09] p-1 pr-2 text-left align-middle leading-[1.15] text-foreground no-underline hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-ring motion-safe:transition-colors"
    >
      {result?.contentType.startsWith('image/') ? (
        <img alt="" className="size-[25px] shrink-0 rounded-lg object-cover" src={result.url} />
      ) : (
        <span className="grid size-[25px] shrink-0 place-items-center rounded-lg bg-contrast/15">
          <FileText aria-hidden className="size-3.5" />
        </span>
      )}
      <span className="grid min-w-0 gap-px text-sm leading-[1.15]">
        <span className="truncate font-medium text-soft">
          {copy.nodeTypes[node.type] ?? copy.node}
        </span>
        <span className="truncate font-semibold">{title}</span>
      </span>
    </a>
  )
}

export function AgentMarkdown({ children, streaming = false, nodes, onFocusNode }: MarkdownProps) {
  const byId = useMemo(() => new Map(nodes?.map((node) => [node.id, node])), [nodes])
  const plugins = useMemo(() => (byId.size ? [...remark, canvasMentions(byId)] : remark), [byId])
  const components = useMemo<Components>(
    () => ({
      ...elements,
      pre: ({ node, children }) => {
        const code = node?.children[0]
        if (code?.type !== 'element' || code.tagName !== 'code') return <pre>{children}</pre>
        const language =
          String(code.properties.className ?? '').match(/language-([^,\s]+)/u)?.[1] ?? ''
        const text = code.children.map((part) => (part.type === 'text' ? part.value : '')).join('')
        return <MessageCode language={language} streaming={streaming} text={text} />
      },
      a: ({ href, children }) => {
        if (!href) return <span>{children}</span>
        const node = nodeFromHref(href, byId)
        if (node !== undefined) {
          return node && onFocusNode ? (
            <NodeMention href={nodeHref(node.id)} node={node} focus={onFocusNode} />
          ) : (
            <span>{children}</span>
          )
        }
        return (
          <a
            href={href}
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-2 hover:text-soft"
          >
            {children}
          </a>
        )
      },
    }),
    [streaming, byId, onFocusNode],
  )
  // Streamdown memoizes blocks by text. Invalidate only when a mentioned node changes.
  const mentions = useMemo(() => {
    if (!byId.size) return ''
    const ids = new Set(children.match(/[a-zA-Z0-9_-]+/g))
    const displayed = []
    for (const id of ids) {
      const node = byId.get(id)
      if (node) displayed.push([id, node.type, node.name, node.data.result?.url, !!onFocusNode])
    }
    return displayed.length ? JSON.stringify(displayed) : ''
  }, [children, byId, onFocusNode])
  if (!children.trim()) return null
  return (
    <Streamdown
      key={mentions}
      skipHtml
      dir="auto"
      className="agent-prose min-w-0 text-sm leading-[1.7] wrap-anywhere"
      components={components}
      remarkPlugins={plugins}
      mode={streaming ? 'streaming' : 'static'}
      isAnimating={streaming}
      controls={false}
      lineNumbers={false}
      animated={
        streaming && {
          animation: 'fadeIn',
          duration: 220,
          stagger: 14,
          maxBacklogMs: 100,
          sep: 'word',
          easing: 'ease-out',
        }
      }
    >
      {children}
    </Streamdown>
  )
}
