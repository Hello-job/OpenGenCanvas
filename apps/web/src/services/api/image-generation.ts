import { accountRequest } from '@opengencanvas/client/services/api/auth'
import type { ImageTask, ImageTaskInput } from '@opengencanvas/client/types/image-generation'

export const createImageTask = (input: ImageTaskInput) =>
  accountRequest<ImageTask>('image-tasks', input, 'POST', { submitCreation: true })

function taskQuery(kind: string, ids?: string[], scopeId?: string) {
  const query = new URLSearchParams()
  if (ids?.length) query.set('ids', ids.join(','))
  if (scopeId) query.set('scopeId', scopeId)
  return `${kind}-tasks${query.size ? `?${query}` : ''}`
}
export const listImageTasks = (ids?: string[], scopeId?: string) =>
  accountRequest<{ tasks: ImageTask[] }>(taskQuery('image', ids, scopeId))

export const createVideoTask = (input: ImageTaskInput) =>
  accountRequest<ImageTask>('video-tasks', input, 'POST', { submitCreation: true })

export const listVideoTasks = (ids?: string[], scopeId?: string) =>
  accountRequest<{ tasks: ImageTask[] }>(taskQuery('video', ids, scopeId))

export const createAudioTask = (input: ImageTaskInput) =>
  accountRequest<ImageTask>('audio-tasks', input, 'POST', { submitCreation: true })
export const listAudioTasks = (ids?: string[], scopeId?: string) =>
  accountRequest<{ tasks: ImageTask[] }>(taskQuery('audio', ids, scopeId))

export const createCanvasImageBatch = (requestId: string, items: ImageTaskInput[]) =>
  accountRequest<{ tasks: ImageTask[] }>('image-task-batches', { requestId, items }, 'POST', {
    submitCreation: true,
  })
