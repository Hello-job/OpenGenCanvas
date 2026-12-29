// @vitest-environment jsdom
import { act, createRef, useImperativeHandle } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { imageSizes, resolveTargets } from '@/lib/image-tool/dedicated-tools'
import { builtinModels } from '@tests/fixtures/models'
import { useImageToolSubmission } from '@/lib/image-tool/hooks/use-image-tool-submission'
import { createImageToolTasks, getImageToolRequest } from '@/lib/image-tool/services/image-tool'
import { APIError } from '@opengencanvas/client/services/api/auth'
import type { ImageToolBatch, ImageToolInput } from '@opengencanvas/client/types/image-tool'

vi.mock('@/lib/image-tool/services/image-tool', () => ({
  createImageToolTasks: vi.fn<typeof createImageToolTasks>(),
  getImageToolRequest: vi.fn<typeof getImageToolRequest>(),
}))

const input: ImageToolInput = {
  scopeId: 'personal:tool-user',
  requestId: '00000000-0000-4000-8000-000000000001',
  modelId: '00000000-0000-4000-8000-000000000002',
  templateRevision: 'revision-1',
  count: 2,
  prompt: 'original prompt',
  style: { id: 'watercolor', revision: 'frozen-style-1' },
  parameters: { ratio: '16:9' },
  inputAssetIds: [],
}
const storageKey = `opengencanvas:image-tool:pending:tool-user:${input.scopeId}`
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

async function mount(productSet = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const root = createRoot(document.createElement('div'))
  clients.push(client)
  roots.push(root)
  const handle = createRef<ReturnType<typeof useImageToolSubmission>>()
  function Probe() {
    const state = useImageToolSubmission('tool-user', input.scopeId, productSet)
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

it('persists the original batch before dispatch and never automatically resends an unknown POST', async () => {
  vi.mocked(createImageToolTasks).mockImplementation(async () => {
    expect(JSON.parse(sessionStorage.getItem(storageKey)!)).toEqual(input)
    throw new TypeError('lost response')
  })
  const current = await mount()
  await act(async () => current().submit(input))
  expect(current().pending).toEqual(input)
  expect(createImageToolTasks).toHaveBeenCalledTimes(1)
  expect(getImageToolRequest).not.toHaveBeenCalled()
  vi.mocked(getImageToolRequest).mockRejectedValue(new APIError(404, 'image_task_not_found'))
  await act(async () => current().reconcile(input))
  expect(current().retryable).toBe(true)
  expect(createImageToolTasks).toHaveBeenCalledTimes(1)
  vi.mocked(createImageToolTasks).mockResolvedValue({
    requestId: input.requestId,
    tasks: [],
  } as ImageToolBatch)
  await act(async () => current().submit(current().pending!))
  expect(createImageToolTasks).toHaveBeenLastCalledWith(input)
  expect(current().pending).toBeNull()
  expect(sessionStorage.getItem(storageKey)).toBeNull()
})

it('reconciles a refresh using a read only receipt lookup, without creating another batch', async () => {
  sessionStorage.setItem(storageKey, JSON.stringify(input))
  vi.mocked(getImageToolRequest).mockResolvedValue({
    requestId: input.requestId,
    tasks: [],
  } as ImageToolBatch)
  const current = await mount()
  expect(getImageToolRequest).toHaveBeenCalledWith(input.scopeId, input.requestId)
  expect(createImageToolTasks).not.toHaveBeenCalled()
  expect(current().pending).toBeNull()
  expect(current().ready).toBe(true)
})

it('keeps a 409 visible, clears the rejected request and does not retry a configuration write', async () => {
  vi.mocked(createImageToolTasks).mockRejectedValue(
    new APIError(409, 'model_configuration_changed'),
  )
  const current = await mount()
  await act(async () => current().submit(input))
  expect(current().error).toContain('配置已被更新')
  expect(current().pending).toBeNull()
  expect(createImageToolTasks).toHaveBeenCalledTimes(1)
})

it('blocks submission when pending-request storage cannot be trusted', async () => {
  sessionStorage.setItem(storageKey, '{"unexpected":true}')
  const current = await mount()
  expect(current().ready).toBe(false)
  expect(current().error).toContain('无法读取')
  await act(async () => current().submit(input))
  expect(createImageToolTasks).not.toHaveBeenCalled()
})

it('recovers all eight resize targets without resubmitting a paid task', async () => {
  const targets = resolveTargets(
    imageSizes.map(([width, height]) => ({ width, height })),
    builtinModels[1],
  )
  expect(targets.map((target) => target.ratio)).toEqual(imageSizes.map((size) => size[2]))
  const resize: ImageToolInput = {
    ...input,
    style: undefined,
    count: targets.length,
    inputAssetIds: ['source'],
    creation: {
      id: crypto.randomUUID(),
      revision: 0,
      templateId: 'image-resize',
      templateRevision: 'image-resize-v1',
      targets,
    },
  }
  sessionStorage.setItem(storageKey, JSON.stringify(resize))
  vi.mocked(getImageToolRequest).mockRejectedValue(new APIError(404, 'image_task_not_found'))
  const current = await mount()
  expect(current().pending?.creation?.targets).toEqual(targets)
  expect(createImageToolTasks).not.toHaveBeenCalled()
})

it('keeps ecommerce recovery separate and reconciles a seven-shot request without resubmission', async () => {
  const product = {
    ...input,
    style: undefined,
    count: 7,
    inputAssetIds: ['product-asset'],
    productSet: {
      platform: 'amazon' as const,
      language: 'en' as const,
      mode: 'smart' as const,
      white: 1,
      scene: 2,
      selling: 2,
      detail: 2,
    },
  }
  sessionStorage.setItem(storageKey, JSON.stringify(input))
  vi.mocked(createImageToolTasks).mockRejectedValue(new TypeError('lost response'))
  vi.mocked(getImageToolRequest).mockRejectedValue(new APIError(404, 'image_task_not_found'))
  const current = await mount(true)
  expect(current().pending).toBeNull()
  await act(async () => current().submit(product))
  expect(current().pending?.count).toBe(7)
  expect(JSON.parse(sessionStorage.getItem(storageKey)!)).toEqual(input)
  const restored = await mount(true)
  expect(restored().pending?.productSet?.platform).toBe('amazon')
  expect(restored().retryable).toBe(true)
  expect(createImageToolTasks).toHaveBeenCalledTimes(1)
})
