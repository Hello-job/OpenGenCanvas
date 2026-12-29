// @vitest-environment jsdom
import { act, createRef, useImperativeHandle } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useVideoToolSubmission } from '@/lib/video-tool/hooks/use-video-tool-submission'
import { createVideoToolTask, getVideoToolRequest } from '@/lib/video-tool/services/video-tool'
import { APIError } from '@opengencanvas/client/services/api/auth'
import type { VideoToolTask, VideoToolInput } from '@/types/video-tool'

vi.mock('@/lib/video-tool/services/video-tool', () => ({
  createVideoToolTask: vi.fn<typeof createVideoToolTask>(),
  getVideoToolRequest: vi.fn<typeof getVideoToolRequest>(),
}))

const input: VideoToolInput = {
  scopeId: 'personal:tool-user',
  requestId: '00000000-0000-4000-8000-000000000001',
  modelId: '00000000-0000-4000-8000-000000000002',
  templateRevision: 'revision-1',
  prompt: 'original prompt',
  parameters: { ratio: '16:9' },
  inputAssetIds: [],
  inputVideoAssetIds: [],
}
const storageKey = `opengencanvas:video-tool:pending:tool-user:${input.scopeId}`
const clients: QueryClient[] = []
const roots: ReturnType<typeof createRoot>[] = []

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  sessionStorage.clear()
  vi.resetAllMocks()
})
afterEach(async () => {
  for (const root of roots.splice(0)) await act(async () => root.unmount())
  for (const client of clients.splice(0)) client.clear()
})

async function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const root = createRoot(document.createElement('div'))
  clients.push(client)
  roots.push(root)
  const handle = createRef<ReturnType<typeof useVideoToolSubmission>>()
  function Probe() {
    const state = useVideoToolSubmission('tool-user', input.scopeId)
    useImperativeHandle(handle, () => state)
    return null
  }
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <Probe />
      </QueryClientProvider>,
    ),
  )
  return () => handle.current!
}

it('persists the original task before dispatch and never automatically resends an unknown POST', async () => {
  vi.mocked(createVideoToolTask).mockImplementation(async () => {
    expect(JSON.parse(sessionStorage.getItem(storageKey)!)).toEqual(input)
    throw new TypeError('lost response')
  })
  const current = await mount()
  await act(async () => current().submit(input))
  expect(current().pending).toEqual(input)
  expect(createVideoToolTask).toHaveBeenCalledTimes(1)
  expect(getVideoToolRequest).not.toHaveBeenCalled()
  vi.mocked(getVideoToolRequest).mockRejectedValue(new APIError(404, 'image_task_not_found'))
  await act(async () => current().reconcile(input))
  expect(current().retryable).toBe(true)
  expect(createVideoToolTask).toHaveBeenCalledTimes(1)
  vi.mocked(createVideoToolTask).mockResolvedValue({
    requestId: input.requestId,
  } as VideoToolTask)
  let accepted: VideoToolTask | undefined
  await act(async () => {
    accepted = await current().submit(current().pending!)
  })
  expect(accepted?.requestId).toBe(input.requestId)
  expect(current().result).toEqual(accepted)
  expect(createVideoToolTask).toHaveBeenLastCalledWith(input)
  expect(current().pending).toBeNull()
  expect(sessionStorage.getItem(storageKey)).toBeNull()
})

it('reconciles a refresh using a read only receipt lookup, without creating another task', async () => {
  sessionStorage.setItem(storageKey, JSON.stringify(input))
  vi.mocked(getVideoToolRequest).mockResolvedValue({
    requestId: input.requestId,
  } as VideoToolTask)
  const current = await mount()
  expect(getVideoToolRequest).toHaveBeenCalledWith(input.scopeId, input.requestId)
  expect(createVideoToolTask).not.toHaveBeenCalled()
  expect(current().pending).toBeNull()
  expect(current().ready).toBe(true)
  expect(current().result?.requestId).toBe(input.requestId)
})

it('keeps a 409 visible, clears the rejected request and does not retry a configuration write', async () => {
  vi.mocked(createVideoToolTask).mockRejectedValue(new APIError(409, 'model_configuration_changed'))
  const current = await mount()
  await act(async () => current().submit(input))
  expect(current().error).toContain('配置已被更新')
  expect(current().pending).toBeNull()
  expect(createVideoToolTask).toHaveBeenCalledTimes(1)
})

it('blocks submission when pending-request storage cannot be trusted', async () => {
  sessionStorage.setItem(storageKey, '{"unexpected":true}')
  const current = await mount()
  expect(current().ready).toBe(false)
  expect(current().error).toContain('无法读取')
  await act(async () => current().submit(input))
  expect(createVideoToolTask).not.toHaveBeenCalled()
})
