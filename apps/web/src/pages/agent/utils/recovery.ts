import { agentMessages } from '@/i18n/messages/agent'
import {
  parseAgentParts,
  renderAgentPrompt,
  validAgentImageOrder,
} from '@/pages/agent/utils/composer'
import { publicText } from '@/pages/agent/utils/presentation'
import type {
  AgentInput,
  AgentRunDetail,
  AgentPromptPart,
  AgentMediaOptions,
} from '@opengencanvas/client/types/agent'

export type AgentConversationDraft = Pick<
  AgentInput,
  'text' | 'parts' | 'imageOrder' | 'modelId' | 'mediaOptions' | 'skillId'
>

function originalTurnInput(detail: AgentRunDetail) {
  const message = detail.messages.find((item) => item.role === 'user')
  if (!message) throw new Error('原始需求无法读取，请重新打开对话')
  const parts = parseAgentParts(message.content.parts ?? [])
  const imageOrder = message.content.imageOrder
  if (!parts || (imageOrder !== undefined && !validAgentImageOrder(parts, imageOrder)))
    throw new Error('原始引用无法读取，请重新打开对话')
  return { parts, imageOrder, text: publicText(message.content) }
}

export function agentRecoveryParts(detail: AgentRunDetail): AgentPromptPart[] {
  const { parts } = originalTurnInput(detail)
  return [
    {
      type: 'text',
      text: agentMessages.runRecovery.continuation(detail.run.turn),
    },
    ...parts.filter((part) => part.type !== 'text'),
  ]
}

// Only a definitive rejection before any tool work can be sent again directly.
export function rejectedRequest(detail: AgentRunDetail) {
  const { run, steps } = detail
  if (
    run.status !== 'failed' ||
    run.errorCode !== 'agent_upstream_rejected' ||
    run.recoveryAction !== 'new_run' ||
    run.mediaOptions?.followup ||
    steps.length !== 1 ||
    steps[0].kind !== 'model' ||
    steps[0].status !== 'rejected' ||
    steps[0].outcome !== 'error' ||
    steps[0].name === 'context_compaction'
  )
    return null
  const message = detail.messages.find((item) => item.role === 'user')
  if (!message) return null
  const text = publicText(message.content)
  // Older versions sent a generated continuation as a separate user turn.
  // Never infer a different request to submit from the contents of a message.
  const instruction = text.replace(/(?:\[(?:image|file) \d+\])+$/, '')
  const turn = Number(instruction.match(/[0-9]+/)?.[0])
  if (turn > 0 && turn < run.turn && instruction === agentMessages.runRecovery.continuation(turn))
    return { kind: 'continuation', turn } as const
  return { kind: 'original' } as const
}

export function agentOriginalDraft(detail: AgentRunDetail) {
  const original = originalTurnInput(detail)
  const structured = original.parts.some((part) => part.type !== 'text')
  const text =
    (structured ? '' : original.text) || renderAgentPrompt(original.parts, original.imageOrder)
  if (!text.trim()) throw new Error('原始需求无法读取，请重新打开对话')
  return {
    text,
    ...(structured ? { parts: original.parts, imageOrder: original.imageOrder } : {}),
    modelId: detail.run.modelId,
    skillId: detail.run.skillId || undefined,
    mediaOptions: {
      ...agentRecoveryMedia(detail.run.mediaOptions),
      canvas: undefined,
      context: undefined,
      followup: undefined,
    },
  }
}

export function agentRecoveryMedia(options?: AgentMediaOptions): AgentMediaOptions {
  return {
    ...options,
    permissionMode: options?.permissionMode ?? 'manual',
    imageModels: options?.imageModels ?? (options?.image ? [options.image] : []),
    videoModels: options?.videoModels ?? (options?.video ? [options.video] : []),
    audioModels: options?.audioModels ?? [],
  }
}
