import { useMemo } from 'react'
import { AIMessageMarkdown } from '@/pages/agent/components/conversation/ai-message-markdown'
import {
  createAgentMessageMarkdownComponents,
  rewriteAgentNodeLinks,
} from '@/pages/agent/components/conversation/chat-ui'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import type { CanvasResourceReference } from '@/pages/agent/open-ai-canvas/types'
const noNodes: CanvasNode[] = []
export function AgentMarkdown({
  children,
  streaming = false,
  nodes = noNodes,
  onFocusNode,
}: {
  children: string
  streaming?: boolean
  nodes?: CanvasNode[]
  onFocusNode?: (id: string) => void
}) {
  const references = useMemo<CanvasResourceReference[]>(
    () =>
      nodes.map((node) => ({
        id: node.id,
        nodeId: node.id,
        sourceType: node.type,
        kind: 'text',
        label: node.name,
        title: node.name,
        active: true,
        previewUrl: node.data.result?.contentType.startsWith('image/')
          ? node.data.result.url
          : undefined,
      })),
    [nodes],
  )
  const components = useMemo(
    () => createAgentMessageMarkdownComponents(references, onFocusNode),
    [references, onFocusNode],
  )
  return (
    <div className="oac-agent">
      <AIMessageMarkdown isStreaming={streaming} components={components}>
        {rewriteAgentNodeLinks(children, references)}
      </AIMessageMarkdown>
    </div>
  )
}
