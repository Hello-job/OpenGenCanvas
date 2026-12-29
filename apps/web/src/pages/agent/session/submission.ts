import { agentMessages } from '@/i18n/messages/agent'
import { APIError } from '@opengencanvas/client/services/api/auth'
import type { AgentInput } from '@opengencanvas/client/types/agent'
import { parseAgentParts, renderAgentPrompt, validAgentImageOrder } from '../utils/composer'

// An unknown acceptance must retain the exact original request, including after reload.
// Session storage is a recovery aid, never proof of ownership or execution success.
export function pendingAgentKey(userId: string, canvasId?: string) {
  return `opengencanvas:agent:pending:${userId}${canvasId ? `:canvas:${canvasId}` : ''}`
}
export function readPendingAgent(
  storage: Pick<Storage, 'getItem'>,
  userId: string,
  canvasId?: string,
): AgentInput | null {
  const value =
    storage.getItem(pendingAgentKey(userId, canvasId)) ?? storage.getItem(pendingAgentKey(userId))
  if (!value) return null
  const request = parseAgentInput(JSON.parse(value))
  const requestCanvas =
    request.mediaOptions?.context?.canvasId ?? request.mediaOptions?.canvas?.canvasId
  return requestCanvas === canvasId ? request : null
}

export function parseAgentInput(input: unknown): AgentInput {
  if (
    !input ||
    typeof input !== 'object' ||
    !('requestId' in input) ||
    typeof input.requestId !== 'string' ||
    !('text' in input) ||
    typeof input.text !== 'string' ||
    !('modelId' in input) ||
    typeof input.modelId !== 'string' ||
    !('modelRevision' in input) ||
    typeof input.modelRevision !== 'string'
  ) {
    throw new Error(agentMessages.submission.storageUnreadable)
  }
  if ('parts' in input || 'imageOrder' in input) {
    const parts = parseAgentParts('parts' in input ? input.parts : [])
    const order = 'imageOrder' in input ? input.imageOrder : undefined
    if (
      !parts ||
      (order !== undefined && !validAgentImageOrder(parts, order)) ||
      renderAgentPrompt(parts, order as string[] | undefined) !== input.text
    )
      throw new Error(agentMessages.submission.referencesUnreadable)
  }
  return input as AgentInput
}
export const acceptanceUnknown = (error: unknown) =>
  !(error instanceof APIError) || error.status >= 500
