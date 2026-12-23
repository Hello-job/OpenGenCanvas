import type { components } from '@openmera/contracts'
import { sessionFetch } from '@openmera/client/services/api/session-fetch'
import { accountRequest, APIError } from '@openmera/client/services/api/auth'
import type { StudioAsset } from '@/types/studio'

export type DirectorImportInput = components['schemas']['DirectorImportInput']
export function listDirectorImports(
  kind: DirectorImportInput['kind'],
  offset: number,
  signal?: AbortSignal,
) {
  return accountRequest<{ assets: StudioAsset[] }>(
    `studios/director-imports?kind=${kind}&offset=${offset}`,
    undefined,
    'GET',
    { signal },
  )
}
export async function uploadDirectorImport(
  file: File,
  input: DirectorImportInput,
): Promise<StudioAsset> {
  const body = new FormData()
  body.set('input', JSON.stringify(input))
  body.set('file', file)
  const response = await sessionFetch('/api/v1/studios/director-imports', {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'X-OpenMera-Request': '1' },
    body,
  })
  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: 'internal_error' }))
    throw new APIError(response.status, error.error)
  }
  return response.json()
}
