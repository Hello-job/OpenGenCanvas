import type { components } from '@openmera/contracts'
import { accountRequest } from '@openmera/client/services/api/auth'

export type AdminMediaRecoverInput = components['schemas']['AdminMediaRecoverInput']

export const recoverAdminVideoTasks = (input: AdminMediaRecoverInput) =>
  accountRequest<components['schemas']['AdminMediaRecoverResult']>(
    'admin/video-task-recoveries',
    input,
  )

export const adminMediaTaskHistory = (taskId: string, signal?: AbortSignal) =>
  accountRequest<components['schemas']['MediaTaskActionHistory']>(
    `admin/media-tasks/${encodeURIComponent(taskId)}/actions`,
    undefined,
    'GET',
    { signal },
  )
