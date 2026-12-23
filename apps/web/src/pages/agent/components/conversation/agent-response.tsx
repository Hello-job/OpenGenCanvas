import { StreamingText } from '@/components/ui/beautiful-ui/streaming-text'
import { AIMessageMarkdown } from '@/pages/agent/components/conversation/ai-message-markdown'
import {
  extractCloudAgentQuickActions,
  createAgentMessageMarkdownComponents,
  rewriteAgentNodeLinks,
} from '@/pages/agent/components/conversation/chat-ui'
import { useMemo } from 'react'
import type { CanvasResourceReference } from '@/pages/agent/open-ai-canvas/types'

const noReferences: CanvasResourceReference[] = []

export function AgentResponse({
  text,
  streaming,
  followUps,
  disabled,
  onCompose,
  references = noReferences,
  onFocusNode,
  incomplete = false,
}: {
  text: string
  streaming: boolean
  followUps: boolean
  disabled: boolean
  onCompose: (text: string) => void
  references?: CanvasResourceReference[]
  onFocusNode?: (id: string) => void
  incomplete?: boolean
}) {
  const choiceBlock = followUps
    ? /((?:接下来|下一步|您|你)[^\n]*可以选择[：:]\s*\n)((?:[ \t]*(?:[-*][ \t]*)?\d{1,2}[.)、][ \t]*[^\n]+\n?)+)\s*$/u.exec(
        text,
      )
    : null
  const parsedChoices = choiceBlock ? extractCloudAgentQuickActions(choiceBlock[2]) : []
  const choices =
    choiceBlock && choiceBlock[2].trim().split(/\r?\n/u).length === parsedChoices.length
      ? parsedChoices
      : []
  // Source parser supplies actions. Keep original text when the list isn't a final choice block.
  const body =
    choices.length && choiceBlock ? text.slice(0, choiceBlock.index) + choiceBlock[1] : text
  const components = useMemo(
    () => createAgentMessageMarkdownComponents(references, onFocusNode),
    [references, onFocusNode],
  )
  return (
    <div data-slot="message" data-from="assistant" className="min-w-0 py-1.5">
      <span className="sr-only">助手</span>
      <StreamingText
        streaming={streaming}
        followUps={choices.map((choice) => choice.prompt)}
        disabled={disabled}
        onFollowUp={onCompose}
      >
        <div className="oac-agent" data-slot="message-content">
          <AIMessageMarkdown isStreaming={streaming} components={components}>
            {rewriteAgentNodeLinks(body, references)}
          </AIMessageMarkdown>
        </div>
      </StreamingText>
      {incomplete && <p className="text-sm text-soft">回复尚未完成</p>}
    </div>
  )
}
