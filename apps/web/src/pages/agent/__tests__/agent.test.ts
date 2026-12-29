import { afterEach, describe, expect, it, vi } from 'vitest'
import { submitAgentRun } from '@/pages/agent/services/agent'
import { accountRequest } from '@opengencanvas/client/services/api/auth'

afterEach(() => vi.unstubAllGlobals())
describe('Agent acceptance response', () => {
  it('reads the accepted run from HTTP 202 without changing empty auth responses', async () => {
    const run = { id: 'accepted-run', sessionId: 'created-session' }
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify(run), { status: 202 }))
      .mockResolvedValueOnce(new Response(null, { status: 202 }))
    vi.stubGlobal('fetch', fetcher)
    const input = {
      requestId: 'request-id',
      expectedRevision: 0,
      modelId: 'model-id',
      modelRevision: 'v1',
      text: '草稿',
    }
    expect(await submitAgentRun(input)).toEqual(run)
    expect(fetcher.mock.calls[0][1]?.body).toBe(JSON.stringify(input))
    expect(
      await accountRequest('auth/password-reset', { email: 'test@example.test' }),
    ).toBeUndefined()
  })
})

describe('Agent state recovery', () => {
  it('reads event pages and the whole task snapshot without sending execution writes', async () => {
    const { getAgentEvents, getAgentTodos } = await import('@/pages/agent/services/agent')
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => new Response('{}'))
    vi.stubGlobal('fetch', fetcher)
    const controller = new AbortController()
    await getAgentEvents('run-id', 42, controller.signal)
    await getAgentTodos('session-id', controller.signal)
    expect(fetcher.mock.calls.map(([path]) => path)).toEqual([
      '/api/v1/agent/runs/run-id/events?after=42&limit=100',
      '/api/v1/agent/sessions/session-id/todos',
    ])
    for (const [, init] of fetcher.mock.calls) {
      expect(init?.method).toBe('GET')
      expect(init?.body).toBeUndefined()
      expect(init?.signal).toBe(controller.signal)
      expect(init?.cache).toBe('no-store')
    }
  })
})

it('sends the current canvas on history, reads, recovery and actions', async () => {
  const api = await import('@/pages/agent/services/agent')
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => new Response('{}'))
  vi.stubGlobal('fetch', fetcher)
  await api.getAgentSessions('cursor', 'a')
  await api.getAgentSession('session', 'a')
  await api.getAgentRun('run', 'a')
  await api.getAgentRequest('request', 'a')
  await api.getAgentTodos('session', undefined, 'a')
  await api.getAgentMedia('session', undefined, 'a')
  await api.getAgentSessionCanvasOperations('session', undefined, 'a')
  await api.getAgentEvents('run', 3, undefined, 'a')
  await api.stopAgentRun('run', 'a')
  await api.getAgentArtifact('artifact', 'a')
  expect(fetcher.mock.calls.map(([path]) => path)).toEqual([
    '/api/v1/agent/sessions?after=cursor&canvasId=a',
    '/api/v1/agent/sessions/session?canvasId=a',
    '/api/v1/agent/runs/run?canvasId=a',
    '/api/v1/agent/requests/request?canvasId=a',
    '/api/v1/agent/sessions/session/todos?canvasId=a',
    '/api/v1/agent/sessions/session/media?canvasId=a',
    '/api/v1/agent/sessions/session/canvas-operations?canvasId=a',
    '/api/v1/agent/runs/run/events?after=3&limit=100&canvasId=a',
    '/api/v1/agent/runs/run/stop?canvasId=a',
    '/api/v1/agent/artifacts/artifact?canvasId=a',
  ])
})
