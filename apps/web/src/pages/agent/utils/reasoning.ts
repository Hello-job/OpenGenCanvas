import type { AgentCatalog, AgentMediaOptions } from '@opengencanvas/client/types/agent'
import { agentMessages } from '@/i18n/messages/agent'

type Effort = NonNullable<AgentMediaOptions['reasoningEffort']>
const efforts: Exclude<Effort, 'provider-default'>[] = [
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
]

export function reasoningSettings(model: AgentCatalog['models'][number], value?: Effort) {
  const levels: Effort[] = [
    'provider-default',
    ...efforts.filter((effort) => model.allowedReasoningEfforts?.includes(effort)),
  ]
  const defaultEffort = model.reasoningEffort ?? 'provider-default'
  const current = value ?? defaultEffort
  const index = levels.indexOf(current)
  // Keep reset available if a saved choice is no longer published.
  if (levels.length === 1 && index >= 0) return
  return {
    current,
    defaultEffort,
    label: index >= 0 ? agentMessages.chatModel.levels[current] : agentMessages.chatModel.invalid,
    maximum: index > 0 && index === levels.length - 1,
    slider: {
      'aria-label': agentMessages.chatModel.reasoning,
      min: 0,
      max: levels.length - 1,
      step: 1,
      value: Math.max(0, index),
      formatValueText: (position: number) => agentMessages.chatModel.levels[levels[position]],
    },
    levels,
  }
}
