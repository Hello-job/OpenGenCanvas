import { APIError } from '@opengencanvas/client/services/api/auth'
import { sessionFetch } from '@opengencanvas/client/services/api/session-fetch'
import type { ToolMediaCatalog } from '@opengencanvas/client/lib/tool-media'

export function toolMediaAction(slot: string) {
  return `/api/v1/admin/settings/tool-media/${slot}`
}

export async function saveToolMedia(slot: string, version: number, file: File | null) {
  const data = new FormData()
  data.set('version', String(version))
  if (file) data.set('file', file)
  else data.set('reset', '1')
  const response = await sessionFetch(toolMediaAction(slot), {
    method: 'POST',
    headers: { 'X-OpenGenCanvas-Request': '1' },
    body: data,
  })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    throw new APIError(response.status, body?.error ?? '')
  }
  const result = (await response.json()) as ToolMediaCatalog
  if (
    result.version !== version + 1 ||
    !result.files ||
    Boolean(result.files[slot]) !== Boolean(file)
  )
    throw new Error('保存结果不完整，请重新载入核对')
  return result
}
