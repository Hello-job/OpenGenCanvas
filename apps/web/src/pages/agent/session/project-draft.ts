import type { AgentInput } from '@opengencanvas/client/types/agent'
import { parseAgentInput } from './submission'

export type AgentProjectDraft = { input: AgentInput; autoSubmit: boolean }

export const agentProjectDraftKey = (userId: string, canvasId: string) =>
  `opengencanvas:agent-project-draft:${userId}:${canvasId}`

export function readAgentProjectDraft(
  userId: string,
  canvasId: string,
): AgentProjectDraft | undefined {
  try {
    const value = sessionStorage.getItem(agentProjectDraftKey(userId, canvasId))
    if (!value) return
    const { input, autoSubmit } = JSON.parse(value)
    const request = parseAgentInput(input)
    if (
      request.sessionId ||
      request.expectedRevision !== 0 ||
      request.mediaOptions?.context ||
      request.mediaOptions?.canvas
    )
      return
    return { input: request, autoSubmit: autoSubmit === true }
  } catch {
    // Accessing a project and its saved conversations does not require draft storage.
  }
}
