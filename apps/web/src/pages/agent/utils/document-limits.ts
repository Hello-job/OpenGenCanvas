import type { AgentDocumentLimits } from '@opengencanvas/client/types/agent'
import { agentMessages } from '@/i18n/messages/agent'

export function documentLimitError(
  limits: AgentDocumentLimits | undefined,
  count: number,
  sizes: readonly number[],
) {
  if (!count) return ''
  const messages = agentMessages.attachments
  if (!limits || count > limits.count) return messages.documentCount(limits?.count ?? 0)
  if (sizes.some((bytes) => bytes > limits.singleMB * 1024 * 1024))
    return messages.singleSize(limits.singleMB)
  if (sizes.reduce((total, bytes) => total + bytes, 0) > limits.totalMB * 1024 * 1024)
    return messages.totalSize(limits.totalMB)
  return ''
}
