import { accountRequest } from '@opengencanvas/client/services/api/auth'
import type { components } from '@opengencanvas/contracts'

export function requestMediaTaskAction(
  id: string,
  operation: 'cancel' | 'recover',
  signal?: AbortSignal,
) {
  return accountRequest<components['schemas']['MediaTaskAction']>(
    `media-tasks/${encodeURIComponent(id)}/${operation}`,
    {},
    'POST',
    { signal },
  )
}
