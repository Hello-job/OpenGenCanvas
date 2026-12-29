import { expireSession } from '@opengencanvas/client/services/api/session-fetch'
import { accountRequest } from '@opengencanvas/client/services/api/auth'
import type { components, operations } from '@opengencanvas/contracts'
import type {
  AgentArtifact,
  AgentMediaRequest,
  AgentEventPage,
  AgentTodoList,
  AgentCatalog,
  AgentInput,
  AgentRun,
  AgentRunDetail,
  AgentSession,
  AgentSessionDetail,
  CreativeSkill,
  AgentInteraction,
  AgentInteractionResponse,
  AgentEvent,
} from '@opengencanvas/client/types/agent'

const scopedPath = (path: string, canvasId?: string) =>
  canvasId
    ? `${path}${path.includes('?') ? '&' : '?'}canvasId=${encodeURIComponent(canvasId)}`
    : path

export const getAgentCatalog = () => accountRequest<AgentCatalog>('agent/models')
type AgentRunBudgetPreference = components['schemas']['AgentRunBudgetPreference']
export const getAgentRunBudgetPreference = (signal: AbortSignal) =>
  accountRequest<AgentRunBudgetPreference>('agent/run-budget-preference', undefined, 'GET', {
    signal,
  })
export const saveAgentRunBudgetPreference = (runLimit: string) =>
  accountRequest<AgentRunBudgetPreference>('agent/run-budget-preference', { runLimit }, 'PUT')
export const getAgentUsage = (signal: AbortSignal) =>
  accountRequest<operations['agentUsage']['responses'][200]['content']['application/json']>(
    'agent/usage',
    undefined,
    'GET',
    { signal },
  )
export const getScriptModelCatalog = () => accountRequest<AgentCatalog>('agent/models?scope=script')
export const getVisionModelCatalog = () =>
  accountRequest<AgentCatalog>('agent/models?scope=image-tool')
export const getStudioModelCatalog = () => accountRequest<AgentCatalog>('agent/models?scope=studio')
export const getDirectorModelCatalog = () =>
  accountRequest<AgentCatalog>('agent/models?scope=director')
export const getCreativeSkills = () => accountRequest<{ skills: CreativeSkill[] }>('agent/skills')
export const getAgentSessions = (after = '', canvasId?: string) =>
  accountRequest<{ sessions: AgentSession[] }>(
    scopedPath(`agent/sessions?after=${encodeURIComponent(after)}`, canvasId),
  )
export const getAgentSession = (id: string, canvasId?: string) =>
  accountRequest<AgentSessionDetail>(scopedPath(`agent/sessions/${id}`, canvasId))
export const getAgentRun = (id: string, canvasId?: string) =>
  accountRequest<AgentRunDetail>(scopedPath(`agent/runs/${id}`, canvasId))
export const getAgentRequest = (id: string, canvasId?: string) =>
  accountRequest<AgentRunDetail>(scopedPath(`agent/requests/${id}`, canvasId))
export const submitAgentRun = (input: AgentInput) =>
  accountRequest<AgentRun>('agent/runs', input, 'POST', {
    acceptedBody: true,
    submitCreation: true,
  })
export const stopAgentRun = (id: string, canvasId?: string) =>
  accountRequest<AgentRun>(scopedPath(`agent/runs/${id}/stop`, canvasId), {})
export const getAgentScriptPreview = (id: string) =>
  accountRequest<components['schemas']['AgentScriptPreview']>(`agent/requests/${id}/script-preview`)
export const getAgentDirectorPreview = (id: string, inspect = false) =>
  accountRequest<components['schemas']['AgentDirectorPreview']>(
    `agent/requests/${id}/director-preview${inspect ? '?mode=inspect' : ''}`,
  )
export const getDirectorConversation = (canvasId: string, nodeId: string, sessionId = '') =>
  accountRequest<components['schemas']['DirectorConversation']>(
    `agent/canvases/${encodeURIComponent(canvasId)}/directors/${encodeURIComponent(nodeId)}/conversation${sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : ''}`,
  )
export const getAgentArtifact = (id: string, canvasId?: string) =>
  accountRequest<AgentArtifact>(scopedPath(`agent/artifacts/${id}`, canvasId))

export const getAgentReviewSubject = (id: string, canvasId?: string) =>
  accountRequest<components['schemas']['AgentReviewPreview']>(
    scopedPath(`agent/interactions/${id}/subject`, canvasId),
  )

export const answerAgentInteraction = (
  id: string,
  input: AgentInteractionResponse,
  canvasId?: string,
) =>
  accountRequest<AgentInteraction>(
    scopedPath(`agent/interactions/${encodeURIComponent(id)}/response`, canvasId),
    input,
  )

export function subscribeAgentSession(
  id: string,
  callbacks: {
    onEvent: (event: AgentEvent) => void
    onState: (state: 'connecting' | 'live' | 'reconnecting') => void
    onReset: () => void
  },
  canvasId?: string,
) {
  callbacks.onState('connecting')
  const source = new EventSource(
    scopedPath(`/api/v1/agent/sessions/${encodeURIComponent(id)}/stream`, canvasId),
    {
      withCredentials: true,
    },
  )
  source.onopen = () => callbacks.onState('live')
  source.onerror = () => callbacks.onState('reconnecting')
  source.addEventListener('reset', () => callbacks.onReset())
  source.addEventListener('auth_expired', () => {
    source.close()
    expireSession()
  })
  source.addEventListener('agent_event', (message: MessageEvent<string>) => {
    try {
      const event = JSON.parse(message.data) as AgentEvent
      if (
        typeof event.sessionSequence !== 'number' ||
        typeof event.runId !== 'string' ||
        typeof event.type !== 'string'
      )
        throw new Error('invalid_agent_event')
      callbacks.onEvent(event)
    } catch {
      callbacks.onReset()
    }
  })
  return () => source.close()
}

export const getAgentEvents = (
  id: string,
  after: number,
  signal?: AbortSignal,
  canvasId?: string,
) =>
  accountRequest<AgentEventPage>(
    scopedPath(`agent/runs/${encodeURIComponent(id)}/events?after=${after}&limit=100`, canvasId),
    undefined,
    'GET',
    { signal },
  )
export const getAgentTodos = (id: string, signal?: AbortSignal, canvasId?: string) =>
  accountRequest<AgentTodoList>(
    scopedPath(`agent/sessions/${encodeURIComponent(id)}/todos`, canvasId),
    undefined,
    'GET',
    { signal },
  )

export const getAgentMedia = (sessionId: string, signal?: AbortSignal, canvasId?: string) =>
  accountRequest<{ requests: AgentMediaRequest[] }>(
    scopedPath(`agent/sessions/${encodeURIComponent(sessionId)}/media`, canvasId),
    undefined,
    'GET',
    { signal },
  )
export const decideAgentMedia = (
  id: string,
  revision: number,
  approve: boolean,
  canvasId?: string,
) =>
  accountRequest<AgentMediaRequest>(
    scopedPath(`agent/media/${encodeURIComponent(id)}/decision`, canvasId),
    {
      revision,
      approve,
    },
  )

export const decideAgentMediaBatch = (
  id: string,
  input: components['schemas']['AgentMediaBatchDecision'],
  canvasId?: string,
) =>
  accountRequest<components['schemas']['AgentMediaRequestList']>(
    scopedPath(`agent/media/${encodeURIComponent(id)}/batch-decision`, canvasId),
    input,
  )

export const getAgentCanvasMedia = (canvasId: string, signal?: AbortSignal) =>
  accountRequest<{ requests: AgentMediaRequest[] }>(
    `agent/canvases/${encodeURIComponent(canvasId)}/media`,
    undefined,
    'GET',
    { signal },
  )
export const submitAgentCanvasMedia = (
  id: string,
  input: components['schemas']['AgentCanvasSubmission'],
  canvasId?: string,
) =>
  accountRequest<AgentMediaRequest>(
    scopedPath(`agent/media/${encodeURIComponent(id)}/canvas-submit`, canvasId),
    input,
  )

export const getAgentCanvasOperations = (canvasId: string, signal?: AbortSignal) =>
  accountRequest<components['schemas']['AgentCanvasOperationList']>(
    `agent/canvases/${encodeURIComponent(canvasId)}/operations`,
    undefined,
    'GET',
    { signal },
  )
export const getAgentSessionCanvasOperations = (
  sessionId: string,
  signal?: AbortSignal,
  canvasId?: string,
) =>
  accountRequest<components['schemas']['AgentCanvasOperationList']>(
    scopedPath(`agent/sessions/${encodeURIComponent(sessionId)}/canvas-operations`, canvasId),
    undefined,
    'GET',
    { signal },
  )
export const decideAgentCanvasOperation = (
  id: string,
  status: 'applied' | 'rejected' | 'conflict',
  errorCode = '',
  canvasId?: string,
) =>
  accountRequest<components['schemas']['AgentCanvasOperation']>(
    scopedPath(`agent/canvas-operations/${encodeURIComponent(id)}/decision`, canvasId),
    { status, errorCode },
  )
