import type { components } from '@opengencanvas/contracts'
import { accountRequest } from '@opengencanvas/client/services/api/auth'

export const getAgentMediaModels = (signal?: AbortSignal, canvasId?: string) =>
  accountRequest<components['schemas']['ModelList']>(
    `agent/media-models${canvasId ? `?canvasId=${encodeURIComponent(canvasId)}` : ''}`,
    undefined,
    'GET',
    {
      signal,
    },
  )
