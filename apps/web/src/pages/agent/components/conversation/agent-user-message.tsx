import type { ReactNode } from 'react'
import { AgentChatMessage } from '@/pages/agent/components/conversation/chat-ui'
import { canvasThemes } from '@/pages/agent/components/conversation/integration'

export function AgentUserMessage({
  id,
  text,
  children,
}: {
  id: string
  text: string
  children?: ReactNode
}) {
  return (
    <div className="oac-agent mb-4" data-slot="message" data-from="user">
      <AgentChatMessage
        item={{
          id,
          role: 'user',
          text,
          content: children ?? (
            <div className="text-sm leading-6 wrap-anywhere whitespace-pre-wrap">{text}</div>
          ),
        }}
        theme={canvasThemes.dark}
      />
    </div>
  )
}
