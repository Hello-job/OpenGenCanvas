import { accountRequest } from '@openmera/client/services/api/auth'
import type { components } from '@openmera/contracts'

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
