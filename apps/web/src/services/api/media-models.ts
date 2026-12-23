import type { components } from '@openmera/contracts'
import { accountRequest } from '@openmera/client/services/api/auth'

export const getAgentMediaModels = (signal?: AbortSignal, canvasId?: string) =>
  accountRequest<components['schemas']['ModelList']>(
    `agent/media-models${canvasId ? `?canvasId=${encodeURIComponent(canvasId)}` : ''}`,
    undefined,
    'GET',
    {
      signal,
    },
  )
