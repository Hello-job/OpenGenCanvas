import { sessionFetch } from '@opengencanvas/client/services/api/session-fetch'
import { accountRequest, APIError } from '@opengencanvas/client/services/api/auth'
import type { AgentFile } from '@opengencanvas/client/types/agent'

export const getAgentFile = (id: string, signal?: AbortSignal) =>
  accountRequest<AgentFile>(`agent/files/${encodeURIComponent(id)}/metadata`, undefined, 'GET', {
    signal,
  })
export async function uploadAgentFile(
  requestId: string,
  file: File,
  signal?: AbortSignal,
): Promise<AgentFile> {
  const form = new FormData()
  form.set('input', JSON.stringify({ requestId }))
  form.set('file', file, file.name)
  const response = await sessionFetch('/api/v1/agent/files/upload', {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    signal,
    headers: { 'X-OpenGenCanvas-Request': '1' },
    body: form,
  })
  if (!response.ok) {
    const body = await response.json().catch(() => ({ error: 'internal_error' }))
    throw new APIError(response.status, body.error)
  }
  return response.json() as Promise<AgentFile>
}
