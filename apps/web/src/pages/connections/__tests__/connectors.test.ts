import { afterEach, expect, it, vi } from 'vitest'
import {
  decideConnectionConsent,
  getConnectionConsent,
  listAgentConnections,
  revokeAgentConnection,
  allowAccountConnection,
} from '@/pages/connections/services/connectors'

afterEach(() => vi.unstubAllGlobals())

it('keeps discovery read-only and sends explicit consent and revocation through protected APIs', async () => {
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => new Response('{}'))
  vi.stubGlobal('fetch', fetcher)
  await listAgentConnections()
  await getConnectionConsent('request/with/slash')
  await decideConnectionConsent('request', false)
  await revokeAgentConnection('connection')
  await allowAccountConnection('connection/with/slash')
  expect(fetcher.mock.calls.map(([path]) => path)).toEqual([
    '/api/v1/connectors',
    '/api/v1/connectors/authorization/request%2Fwith%2Fslash',
    '/api/v1/connectors/authorization/request',
    '/api/v1/connectors/connection',
    '/api/v1/connectors/connection%2Fwith%2Fslash/account-access',
  ])
  expect(fetcher.mock.calls.map(([, options]) => options?.method)).toEqual([
    'GET',
    'GET',
    'POST',
    'DELETE',
    'POST',
  ])
  expect(fetcher.mock.calls[2][1]?.body).toBe(
    JSON.stringify({ approve: false, accountAccess: true }),
  )
  expect(fetcher.mock.calls[4][1]?.body).toBe(JSON.stringify({ accountAccess: true }))
  for (const [, options] of fetcher.mock.calls) expect(options?.cache).toBe('no-store')
  expect(fetcher.mock.calls[2][1]?.headers).toEqual({
    'Content-Type': 'application/json',
    'X-OpenGenCanvas-Credit-Confirmation': 'request',
    'X-OpenGenCanvas-Credit-Scale': '1000000',
    'X-OpenGenCanvas-Request': '1',
  })
})

it('propagates consent and revoke failures without a retry or success fallback', async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockImplementation(
      async () => new Response(JSON.stringify({ error: 'connector_not_found' }), { status: 404 }),
    )
  vi.stubGlobal('fetch', fetcher)
  await expect(decideConnectionConsent('expired', true)).rejects.toThrow('连接或授权请求已失效')
  await expect(revokeAgentConnection('missing')).rejects.toThrow('连接或授权请求已失效')
  await expect(allowAccountConnection('missing')).rejects.toThrow('连接或授权请求已失效')
  expect(fetcher).toHaveBeenCalledTimes(3)
})
