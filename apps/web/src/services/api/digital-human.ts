import type { components } from '@opengencanvas/contracts'
import { accountRequest, APIError } from '@opengencanvas/client/services/api/auth'
import { sessionFetch } from '@opengencanvas/client/services/api/session-fetch'

export type DigitalHumanInput = components['schemas']['DigitalHumanInput']
export type DigitalHumanTask = components['schemas']['DigitalHumanTask']
const base = 'tools/digital-human'

export const getDigitalHumanOptions = (signal?: AbortSignal) =>
  accountRequest<components['schemas']['DigitalHumanOptions']>(
    base + '/options',
    undefined,
    'GET',
    { signal },
  )

export const createDigitalHumanTask = (input: DigitalHumanInput) =>
  accountRequest<DigitalHumanTask>(base + '/tasks', input, 'POST', { submitCreation: true })

export const getDigitalHumanRequest = (scopeId: string, id: string) =>
  accountRequest<DigitalHumanTask>(
    base + '/requests/' + encodeURIComponent(id) + '?' + new URLSearchParams({ scopeId }),
  )

export const getDigitalHumanTask = (scopeId: string, id: string, signal?: AbortSignal) =>
  accountRequest<DigitalHumanTask>(
    base + '/tasks/' + encodeURIComponent(id) + '?' + new URLSearchParams({ scopeId }),
    undefined,
    'GET',
    { signal },
  )

export function listDigitalHumanTasks(
  scopeId: string,
  signal?: AbortSignal,
  cursor?: string | null,
) {
  const search = new URLSearchParams({ scopeId })
  if (cursor) search.set('cursor', cursor)
  return accountRequest<components['schemas']['DigitalHumanPage']>(
    base + '/tasks?' + search,
    undefined,
    'GET',
    { signal },
  )
}

export async function uploadDigitalHumanAudio(scopeId: string, requestId: string, file: Blob) {
  if (file.size > 16 * 1024 * 1024) throw new Error('驱动音频超过 16 MB')
  const form = new FormData()
  form.set('input', JSON.stringify({ scopeId, requestId }))
  form.set('file', file, 'audio')
  const res = await sessionFetch('/api/v1/' + base + '/audio', {
    method: 'POST',
    body: form,
    credentials: 'same-origin',
    headers: { 'X-OpenGenCanvas-Request': '1' },
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: 'invalid_media_asset' }))
    throw new APIError(res.status, body.error)
  }
  return res.json() as Promise<components['schemas']['AudioAsset']>
}
