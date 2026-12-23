import { afterEach, expect, it, vi } from 'vitest'
import { getCanvasMediaUpload } from '@/services/api/media-assets'

afterEach(() => vi.unstubAllGlobals())

it('recovers archived media with a read-only account/canvas scoped request', async () => {
  const asset = { id: 'asset', contentType: 'image/png' }
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValue(new Response(JSON.stringify(asset), { status: 200 }))
  vi.stubGlobal('fetch', fetch)
  expect(await getCanvasMediaUpload('canvas', 'output')).toEqual(asset)
  expect(fetch).toHaveBeenCalledExactlyOnceWith(
    '/api/v1/media-assets/uploads/output?canvasId=canvas',
    expect.objectContaining({ method: 'GET', cache: 'no-store', credentials: 'same-origin' }),
  )
})

it('treats only an authoritative 404 as an unarchived output', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>()
  vi.stubGlobal('fetch', fetch)
  fetch.mockResolvedValueOnce(
    new Response(JSON.stringify({ error: 'canvas_not_found' }), { status: 404 }),
  )
  expect(await getCanvasMediaUpload('canvas', 'output')).toBeNull()
  for (const status of [409, 500, 503]) {
    fetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'internal_error' }), { status }),
    )
    await expect(getCanvasMediaUpload('canvas', 'output')).rejects.toMatchObject({ status })
  }
  fetch.mockRejectedValueOnce(new TypeError('connection lost'))
  await expect(getCanvasMediaUpload('canvas', 'output')).rejects.toThrow('网络连接失败，请稍后重试')
  expect(fetch.mock.calls.every(([, input]) => input?.method === 'GET')).toBe(true)
})
