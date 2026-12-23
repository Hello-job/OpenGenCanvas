import type { ReactNode } from 'react'

type UserMessageProps = {
  id: string
  text: string
  children?: ReactNode
}

export function AgentUserMessage({ id, text, children }: UserMessageProps) {
  return (
    <div
      data-slot="message"
      data-from="user"
      data-message-id={id}
      className="mb-4 flex justify-end"
    >
      <div className="ogc-request-bubble max-w-[82%] min-w-0 rounded-[var(--radius-content)] rounded-br-lg bg-accent px-4 py-3 text-right text-sm leading-6 wrap-anywhere whitespace-pre-wrap text-foreground">
        {children ?? text}
      </div>
    </div>
  )
}
