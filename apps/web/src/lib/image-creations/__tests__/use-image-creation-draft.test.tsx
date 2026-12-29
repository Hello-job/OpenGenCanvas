// @vitest-environment jsdom
import { act, createRef, useImperativeHandle } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useImageCreationDraft } from '@/lib/image-creations/hooks/use-image-creation-draft'
import { getImageDraft, saveImageDraft } from '@/lib/image-creations/services/image-creations'
import { APIError } from '@opengencanvas/client/services/api/auth'
import type { ImageToolInput } from '@opengencanvas/client/types/image-tool'
import type { ImageCreationDraft } from '@opengencanvas/client/types/image-creations'

vi.mock('@/lib/image-creations/services/image-creations', () => ({
  getImageDraft: vi.fn<typeof getImageDraft>(),
  saveImageDraft: vi.fn<typeof saveImageDraft>(),
}))
const input: ImageToolInput = {
  scopeId: 'personal:draft-user',
  requestId: '',
  modelId: '',
  templateRevision: '',
  count: 1,
  prompt: '',
  parameters: {},
  inputAssetIds: [],
}
const roots: ReturnType<typeof createRoot>[] = []
const response = (revision: number, data: ImageToolInput | null): ImageCreationDraft => ({
  scopeId: input.scopeId,
  context: 'new',
  revision,
  data,
  references: [],
  updatedAt: '2026-11-09T00:00:00Z',
})
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.useFakeTimers()
  vi.resetAllMocks()
  vi.mocked(getImageDraft).mockResolvedValue(response(0, null))
})
afterEach(async () => {
  for (const root of roots.splice(0)) await act(async () => root.unmount())
  vi.useRealTimers()
})
async function mount() {
  const root = createRoot(document.createElement('div'))
  roots.push(root)
  const handle = createRef<ReturnType<typeof useImageCreationDraft>>()
  const restore = vi.fn<(value: ImageCreationDraft) => void>()
  function Probe({ value }: { value: ImageToolInput }) {
    const state = useImageCreationDraft(input.scopeId, 'new', value, true, restore)
    useImperativeHandle(handle, () => state)
    return null
  }
  const render = (value: ImageToolInput) =>
    act(async () => {
      root.render(<Probe value={value} />)
    })
  await render(input)
  return { current: () => handle.current!, restore, render }
}
it('keeps edits made during a save and serially submits them with the confirmed revision', async () => {
  let finish!: (value: ImageCreationDraft) => void
  vi.mocked(saveImageDraft)
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    )
    .mockImplementationOnce(async (_scope, _context, _revision, data) => response(2, data))
  const view = await mount()
  expect(view.restore).toHaveBeenCalledExactlyOnceWith(response(0, null))
  view.restore.mockClear()
  await view.render({ ...input, prompt: 'first edit' })
  await act(async () => {
    await vi.advanceTimersByTimeAsync(650)
  })
  expect(saveImageDraft).toHaveBeenCalledTimes(1)
  await view.render({ ...input, prompt: 'new edit during save' })
  await act(async () => {
    await vi.advanceTimersByTimeAsync(650)
  })
  expect(saveImageDraft).toHaveBeenCalledTimes(1)
  await act(async () => {
    finish(response(1, { ...input, prompt: 'first edit' }))
  })
  await act(async () => {
    await vi.advanceTimersByTimeAsync(650)
  })
  expect(saveImageDraft).toHaveBeenLastCalledWith(input.scopeId, 'new', 1, {
    ...input,
    prompt: 'new edit during save',
  })
  expect(view.current().dirty).toBe(false)
  expect(view.restore).not.toHaveBeenCalled()
})
it('stops saving after a conflict and keeps local input until explicit server reload', async () => {
  vi.mocked(saveImageDraft).mockRejectedValue(new APIError(409, 'image_request_conflict'))
  const view = await mount()
  expect(view.restore).toHaveBeenCalledExactlyOnceWith(response(0, null))
  view.restore.mockClear()
  await view.render({ ...input, prompt: 'local' })
  await act(async () => {
    await vi.advanceTimersByTimeAsync(650)
  })
  await view.render({ ...input, prompt: 'still local' })
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000)
  })
  expect(saveImageDraft).toHaveBeenCalledTimes(1)
  expect(view.current().error).toBeTruthy()
  expect(view.current().dirty).toBe(true)
  expect(view.restore).not.toHaveBeenCalled()

  const saved = response(2, { ...input, prompt: 'server draft' })
  vi.mocked(getImageDraft).mockResolvedValueOnce(saved)
  await act(async () => view.current().reload())
  expect(view.restore).toHaveBeenCalledExactlyOnceWith(saved)
})
it('does not save defaults when the server draft cannot be read', async () => {
  vi.mocked(getImageDraft).mockRejectedValue(new Error('offline'))
  const view = await mount()
  await view.render({ ...input, prompt: 'new input' })
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000)
  })
  expect(view.current().ready).toBe(false)
  expect(saveImageDraft).not.toHaveBeenCalled()
})
it('restores the saved request and its authorized reference metadata without generating', async () => {
  const saved = response(4, { ...input, prompt: 'saved input' })
  vi.mocked(getImageDraft).mockResolvedValue(saved)
  const view = await mount()
  expect(view.restore).toHaveBeenCalledWith(saved)
  expect(view.current().ready).toBe(true)
})
