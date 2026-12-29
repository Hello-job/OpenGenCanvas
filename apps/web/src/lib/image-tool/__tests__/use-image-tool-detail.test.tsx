// @vitest-environment jsdom
import { act, createRef, useImperativeHandle } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useImageToolDetail } from '@/lib/image-tool/hooks/use-image-tool-detail'
import {
  createImageToolTasks,
  getImageToolInput,
  getImageToolTask,
  reconcileImageToolTask,
} from '@/lib/image-tool/services/image-tool'
import { imageToolReuse } from '@tests/fixtures/image-tool'
import type { ImageToolReuse, ImageToolTask } from '@opengencanvas/client/types/image-tool'

vi.mock('@/lib/image-tool/services/image-tool', () => ({
  getImageToolTask: vi.fn<typeof getImageToolTask>(),
  getImageToolInput: vi.fn<typeof getImageToolInput>(),
  reconcileImageToolTask: vi.fn<typeof reconcileImageToolTask>(),
  createImageToolTasks: vi.fn<typeof createImageToolTasks>(),
}))
const clients: QueryClient[] = []
const roots: ReturnType<typeof createRoot>[] = []
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.resetAllMocks()
  vi.mocked(getImageToolTask).mockResolvedValue(imageToolReuse.task)
})
afterEach(async () => {
  for (const root of roots.splice(0)) await act(async () => root.unmount())
  for (const client of clients.splice(0)) client.clear()
})

async function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const root = createRoot(document.createElement('div'))
  roots.push(root)
  clients.push(client)
  const onReuse = vi.fn<(input: ImageToolReuse) => void>()
  const onClose = vi.fn<() => void>()
  const handle = createRef<ReturnType<typeof useImageToolDetail>>()
  function Probe() {
    const detail = useImageToolDetail(
      'tool-user',
      imageToolReuse.task.scopeId,
      imageToolReuse.task,
      onReuse,
      onClose,
    )
    useImperativeHandle(handle, () => detail)
    return null
  }
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <Probe />
      </QueryClientProvider>,
    ),
  )
  return { current: () => handle.current!, root, onReuse, onClose }
}

it('looks up the original task once on repeated clicks and never submits generation', async () => {
  let complete!: (task: ImageToolTask) => void
  vi.mocked(reconcileImageToolTask).mockImplementation(
    () =>
      new Promise((resolve) => {
        complete = resolve
      }),
  )
  const probe = await mount()
  let pending!: Promise<void>
  await act(async () => {
    pending = probe.current().run('reconcile')
    void probe.current().run('reconcile')
  })
  expect(reconcileImageToolTask).toHaveBeenCalledTimes(1)
  expect(createImageToolTasks).not.toHaveBeenCalled()
  await act(async () => {
    complete({ ...imageToolReuse.task, status: 'processing' })
    await pending
  })
  expect(probe.current().task.status).toBe('processing')
})

it('reuses the authorized complete input without creating a generation', async () => {
  vi.mocked(getImageToolInput).mockResolvedValue(imageToolReuse)
  const probe = await mount()
  await act(async () => probe.current().run('reuse'))
  expect(probe.onReuse).toHaveBeenCalledExactlyOnceWith(imageToolReuse)
  expect(probe.onClose).toHaveBeenCalledTimes(1)
  expect(createImageToolTasks).not.toHaveBeenCalled()
})

it('does not overwrite newer input after the detail has been closed', async () => {
  let complete!: (input: ImageToolReuse) => void
  vi.mocked(getImageToolInput).mockImplementation(
    () =>
      new Promise((resolve) => {
        complete = resolve
      }),
  )
  const probe = await mount()
  let pending!: Promise<void>
  await act(async () => {
    pending = probe.current().run('reuse')
  })
  await act(async () => probe.root.unmount())
  roots.splice(roots.indexOf(probe.root), 1)
  await act(async () => {
    complete(imageToolReuse)
    await pending
  })
  expect(probe.onReuse).not.toHaveBeenCalled()
  expect(probe.onClose).not.toHaveBeenCalled()
})

it('keeps the current draft when reading the original references fails', async () => {
  vi.mocked(getImageToolInput).mockRejectedValue(new Error('原参考图无法读取'))
  const probe = await mount()
  await act(async () => probe.current().run('reuse'))
  expect(probe.current().error).toBe('原参考图无法读取')
  expect(probe.onReuse).not.toHaveBeenCalled()
  expect(probe.onClose).not.toHaveBeenCalled()
})
