import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const replace = vi.fn<(url: string) => void>()
const fetchMock = vi.fn<typeof fetch>()
beforeEach(() => {
  vi.resetModules()
  replace.mockReset().mockImplementation(() => {
    setTimeout(() => window.dispatchEvent(new Event('pagehide')), 0)
  })
  fetchMock.mockReset()
  vi.stubGlobal(
    'window',
    Object.assign(new EventTarget(), {
      location: { origin: 'http://127.0.0.1:3030', pathname: '/agent', replace },
    }),
  )
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})
const failure = (status: number, error: string) =>
  new Response(JSON.stringify({ error }), { status })

it('redirects expired concurrent API requests once and preserves the error response', async () => {
  const { sessionFetch } = await import('@opengencanvas/client/services/api/session-fetch')
  fetchMock.mockImplementation(async () => failure(401, 'unauthorized'))
  replace.mockImplementation(() => {})
  const settled = vi.fn<() => void>()
  const pending = Promise.all([
    sessionFetch('/api/v1/agent/runs'),
    sessionFetch('/api/v1/agent/files/upload'),
  ])
  void pending.then(settled)
  await vi.waitFor(() => expect(replace).toHaveBeenCalled())
  expect(settled).not.toHaveBeenCalled()
  window.dispatchEvent(new Event('pagehide'))
  const results = await pending
  expect(replace).toHaveBeenCalledExactlyOnceWith('/login?returnTo=%2Fagent')
  expect(await results[0].json()).toEqual({ error: 'unauthorized' })
})

it('keeps wrong passwords, Google credentials, real permission failures and upstream 401 in place', async () => {
  const { sessionFetch } = await import('@opengencanvas/client/services/api/session-fetch')
  for (const [path, status, error] of [
    ['/api/v1/auth/login', 401, 'invalid_credentials'],
    ['/api/v1/auth/password', 401, 'invalid_credentials'],
    ['/api/v1/auth/google/link', 401, 'google_invalid_credential'],
    ['/api/v1/admin/models', 403, 'forbidden'],
    ['https://assets.example/file', 401, 'unauthorized'],
  ] as const) {
    fetchMock.mockResolvedValueOnce(failure(status, error))
    expect((await sessionFetch(path)).status).toBe(status)
  }
  expect(replace).not.toHaveBeenCalled()
})

it('exits an expired password or Google binding session instead of exempting the entire endpoint', async () => {
  const { sessionFetch } = await import('@opengencanvas/client/services/api/session-fetch')
  fetchMock.mockResolvedValueOnce(failure(401, 'unauthorized'))
  await sessionFetch('/api/v1/auth/password')
  expect(replace).toHaveBeenCalledExactlyOnceWith('/login?returnTo=%2Fagent')
})

it('does not replay failed writes and preserves cancellation', async () => {
  const { sessionFetch } = await import('@opengencanvas/client/services/api/session-fetch')
  fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
  await expect(sessionFetch('/api/v1/agent/runs', { method: 'POST' })).rejects.toThrow(
    '网络连接失败',
  )
  expect(fetchMock).toHaveBeenCalledTimes(1)
  const aborted = new DOMException('Aborted', 'AbortError')
  fetchMock.mockRejectedValueOnce(aborted)
  await expect(sessionFetch('/api/v1/agent/runs')).rejects.toBe(aborted)
})

it('applies session expiry to the real multipart upload entry point', async () => {
  const { uploadAgentFile } = await import('@/pages/agent/services/agent-files')
  fetchMock.mockResolvedValueOnce(failure(401, 'unauthorized'))
  await expect(uploadAgentFile('request', new File(['hello'], 'hello.txt'))).rejects.toMatchObject({
    status: 401,
  })
  expect(replace).toHaveBeenCalledExactlyOnceWith('/login?returnTo=%2Fagent')
})

it('returns an expired admin session to the same admin page after login', async () => {
  window.location.pathname = '/admin/models'
  window.location.search = '?connection=fixture'
  const { sessionFetch } = await import('@opengencanvas/client/services/api/session-fetch')
  fetchMock.mockResolvedValueOnce(failure(401, 'unauthorized'))
  await sessionFetch('/api/v1/admin/models')
  expect(replace).toHaveBeenCalledExactlyOnceWith(
    '/login?returnTo=%2Fadmin%2Fmodels%3Fconnection%3Dfixture',
  )
})

it('sends an expired independent admin session to web login without losing its destination', async () => {
  vi.stubEnv('VITE_WEB_ORIGIN', 'http://127.0.0.1:3030')
  vi.stubGlobal(
    'window',
    Object.assign(new EventTarget(), {
      location: {
        origin: 'http://127.0.0.1:3031',
        pathname: '/admin/models',
        search: '?connection=fixture',
        replace,
      },
    }),
  )
  window.location.pathname = '/admin/models'
  window.location.search = '?connection=fixture'
  const { sessionFetch } = await import('@opengencanvas/client/services/api/session-fetch')
  fetchMock.mockResolvedValueOnce(failure(401, 'unauthorized'))
  await sessionFetch('/api/v1/admin/models')
  expect(replace).toHaveBeenCalledExactlyOnceWith(
    'http://127.0.0.1:3030/login?returnTo=%2Fadmin%2Fmodels%3Fconnection%3Dfixture',
  )
})

it('allows a new redirect after a cancelled navigation', async () => {
  const { expireSession } = await import('@opengencanvas/client/services/api/session-fetch')
  const navigation = new EventTarget()
  Object.assign(window, { navigation })
  replace.mockImplementationOnce(() => navigation.dispatchEvent(new Event('navigateerror')))
  await expireSession()
  await expireSession()
  expect(replace).toHaveBeenCalledTimes(2)
})

it('does not redirect the login form back to itself', async () => {
  window.location.pathname = '/login'
  const { sessionFetch } = await import('@opengencanvas/client/services/api/session-fetch')
  fetchMock.mockResolvedValueOnce(failure(401, 'unauthorized'))
  expect((await sessionFetch('/api/v1/auth/me')).status).toBe(401)
  expect(replace).not.toHaveBeenCalled()
})
