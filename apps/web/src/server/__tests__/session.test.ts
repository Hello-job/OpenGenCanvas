import { afterEach, expect, it, vi } from 'vitest'
import { readSession } from '../session'

afterEach(() => vi.unstubAllGlobals())

it('recognizes guests even when the account service is unavailable', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>()
  vi.stubGlobal('fetch', fetch)
  for (const cookie of [
    null,
    'theme=dark',
    'other_opengencanvas_session=x',
    'opengencanvas_session=; theme=dark',
  ])
    expect(await readSession(cookie)).toBeNull()
  expect(fetch).not.toHaveBeenCalled()
})

it('distinguishes a revoked session from a service failure', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>()
  vi.stubGlobal('fetch', fetch)
  const cookie = 'theme=dark; opengencanvas_session=example'
  fetch.mockResolvedValueOnce(new Response(null, { status: 401 }))
  expect(await readSession(cookie)).toBeNull()
  fetch.mockResolvedValueOnce(new Response(null, { status: 503 }))
  await expect(readSession(cookie)).rejects.toThrow('账户服务暂时不可用')
})
