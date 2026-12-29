import type { components } from '@opengencanvas/contracts'
import { accountRequest } from '@opengencanvas/client/services/api/auth'

export type VideoReverseInput = components['schemas']['VideoReverseInput']
export type VideoReverseTask = components['schemas']['VideoReverseTask']

const base = 'tools/video-reverse'

export const getVideoReverseModels = (signal?: AbortSignal) =>
  accountRequest<components['schemas']['AgentCatalog']>(base + '/models', undefined, 'GET', {
    signal,
  })

export const createVideoReverse = (input: VideoReverseInput) =>
  accountRequest<VideoReverseTask>(base + '/tasks', input, 'POST', { submitCreation: true })

export const getVideoReverse = (scopeId: string, requestId: string, signal?: AbortSignal) =>
  accountRequest<VideoReverseTask>(
    base + '/requests/' + encodeURIComponent(requestId) + '?' + new URLSearchParams({ scopeId }),
    undefined,
    'GET',
    { signal },
  )
