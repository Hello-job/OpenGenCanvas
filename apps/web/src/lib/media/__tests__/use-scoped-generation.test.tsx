// @vitest-environment jsdom
import { builtinModels } from '@tests/fixtures/models'
import { APIError } from '@opengencanvas/client/services/api/auth'
import { imageInput } from '@/pages/canvas/editor/image/generation'
import { act, createRef, useImperativeHandle } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import { useImageGeneration } from '@/pages/canvas/hooks/use-image-generation'
import {
  listImageTasks,
  listVideoTasks,
  listAudioTasks,
  createImageTask,
  createVideoTask,
  createAudioTask,
} from '@/services/api/image-generation'

vi.mock('@/services/api/image-generation', () => ({
  listImageTasks: vi.fn<typeof listImageTasks>(),
  listVideoTasks: vi.fn<typeof listVideoTasks>(),
  listAudioTasks: vi.fn<typeof listAudioTasks>(),
  createImageTask: vi.fn<typeof createImageTask>(),
  createVideoTask: vi.fn<typeof createVideoTask>(),
  createAudioTask: vi.fn<typeof createAudioTask>(),
}))
it('waits for persisted scope before reading task history and never generates on hydration', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.mocked(listImageTasks).mockResolvedValue({ tasks: [] })
  vi.mocked(listVideoTasks).mockResolvedValue({ tasks: [] })
  vi.mocked(listAudioTasks).mockResolvedValue({ tasks: [] })
  const editor = createCanvasEditor()
  const root = createRoot(document.createElement('div'))
  function Probe() {
    useImageGeneration(editor)
    return null
  }
  try {
    await act(async () => root.render(<Probe />))
    expect(listImageTasks).not.toHaveBeenCalled()
    expect(listVideoTasks).not.toHaveBeenCalled()
    expect(listAudioTasks).not.toHaveBeenCalled()
    const scopeId = 'team:00000000-0000-4000-8000-000000000043'
    await act(async () => {
      editor.session.setState({ scopeId, canEdit: true })
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    expect(listImageTasks).toHaveBeenCalledWith(undefined, scopeId)
    expect(listVideoTasks).toHaveBeenCalledWith(undefined, scopeId)
    expect(listAudioTasks).toHaveBeenCalledWith(undefined, scopeId)
    expect(createImageTask).not.toHaveBeenCalled()
    expect(createVideoTask).not.toHaveBeenCalled()
    expect(createAudioTask).not.toHaveBeenCalled()
  } finally {
    await act(async () => root.unmount())
    editor.queryClient.clear()
    vi.resetAllMocks()
  }
})

it('checks the displayed quote after saving, retries the identical body and drops rejected quotes', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  for (const list of [listImageTasks, listVideoTasks, listAudioTasks])
    vi.mocked(list).mockResolvedValue({ tasks: [] })
  const editor = createCanvasEditor(builtinModels)
  const scopeId = 'personal:fixture'
  editor.session.setState({ scopeId, writable: true })
  editor.commands.add('image', { x: 0, y: 0 })
  const id = editor.read().nodes[0].id
  editor.commands.edit(id, '原提示词')
  const input = imageInput(editor.read(), builtinModels, id)
  const quote = { id: crypto.randomUUID(), scopeId, input }
  let changeWhileSaving = false
  const before = vi.fn<() => Promise<{ scopeId: string }>>(async () => {
    if (changeWhileSaving) editor.commands.edit(id, '新提示词')
    return { scopeId }
  })
  const ref = createRef<ReturnType<typeof useImageGeneration>['submit']>()
  function Probe() {
    const { submit } = useImageGeneration(editor, before)
    useImperativeHandle(ref, () => submit, [submit])
    return null
  }
  const root = createRoot(document.createElement('div'))
  try {
    await act(async () => root.render(<Probe />))
    const submit = ref.current!
    await act(() => submit(id, { ...quote, expiresAt: '2000-01-01T00:00:00Z' }))
    expect(editor.images.read().submissions[id]?.error).toContain('过期')
    changeWhileSaving = true
    await act(() => submit(id, quote))
    expect(editor.images.read().submissions[id]?.error).toContain('输入已改变')
    expect(createImageTask).not.toHaveBeenCalled()
    changeWhileSaving = false
    editor.commands.edit(id, '原提示词')
    const key = ['canvas-generation-estimate', id, { bindQuote: true }]
    editor.queryClient.setQueryData(key, { quoteId: quote.id })
    vi.mocked(createImageTask)
      .mockRejectedValueOnce(new Error('网络中断'))
      .mockRejectedValueOnce(new APIError(409, 'credit_quote_changed'))
    await act(() => submit(id, quote))
    const frozen = vi.mocked(createImageTask).mock.calls[0][0]
    expect(frozen).toMatchObject({
      ...input,
      scopeId,
      quoteId: quote.id,
      requestId: expect.any(String),
    })
    expect(editor.images.read().submissions[id]?.retryable).toBe(true)
    expect(editor.queryClient.getQueryData(key)).toBeUndefined()
    editor.commands.edit(id, '重试期间的草稿')
    await act(() => submit(id))
    expect(vi.mocked(createImageTask).mock.calls).toEqual([[frozen], [frozen]])
    expect(before).toHaveBeenCalledTimes(4)
    expect(editor.images.read().submissions[id]).toMatchObject({
      retryable: false,
      error: expect.stringContaining('报价'),
    })
  } finally {
    await act(async () => root.unmount())
    editor.queryClient.clear()
    vi.resetAllMocks()
  }
})
