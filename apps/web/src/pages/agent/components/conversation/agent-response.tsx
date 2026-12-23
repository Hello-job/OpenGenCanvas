import { StreamingText } from '@/components/ui/beautiful-ui/streaming-text'
import { conversationMessages as copy } from '@/i18n/messages/conversation-text'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import { followUpOptions } from '../../utils/follow-up-options'
import { AgentMarkdown } from './agent-markdown'

type ResponseProps = {
  text: string
  streaming: boolean
  followUps: boolean
  disabled: boolean
  onCompose: (text: string) => void
  nodes?: CanvasNode[]
  onFocusNode?: (id: string) => void
  incomplete?: boolean
}

export function AgentResponse({
  text,
  streaming,
  followUps,
  disabled,
  onCompose,
  nodes,
  onFocusNode,
  incomplete,
}: ResponseProps) {
  const { body, prompts } = followUps ? followUpOptions(text) : { body: text, prompts: [] }
  return (
    <div data-slot="message" data-from="assistant" className="min-w-0 py-1.5">
      <span className="sr-only">{copy.assistant}</span>
      <StreamingText
        streaming={streaming}
        followUps={prompts}
        disabled={disabled}
        onFollowUp={onCompose}
      >
        <div data-slot="message-content">
          <AgentMarkdown streaming={streaming} nodes={nodes} onFocusNode={onFocusNode}>
            {body}
          </AgentMarkdown>
        </div>
      </StreamingText>
      {incomplete && <p className="text-sm text-soft">{copy.incomplete}</p>}
    </div>
  )
}
