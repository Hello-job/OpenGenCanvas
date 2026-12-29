// @vitest-environment jsdom
import { act, createElement, useLayoutEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EditorContext, PersistenceContext } from '@/pages/canvas/components/context'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import { CanvasSaveController } from '@/pages/canvas/editor/save-controller'
import { uploadAgentImage } from '@/services/api/image-assets'
import type { ImageAsset } from '@opengencanvas/client/types/image-generation'
import type { AgentPromptPart } from '@opengencanvas/client/types/agent'
import { useAgentAttachmentUpload } from '@/pages/agent/hooks/use-agent-attachment-upload'

vi.mock('@/services/api/image-assets', () => ({
  uploadAgentImage: vi.fn<typeof uploadAgentImage>(),
}))

let current: ReturnType<typeof useAgentAttachmentUpload>
let root: Root
let host: HTMLDivElement
let client: QueryClient
const uploaded = vi.fn<(part: AgentPromptPart) => void>()
const busyChanged = vi.fn<(busy: boolean) => void>()
const asset = { id: 'attachment-asset' } as ImageAsset
const file = () => new File(['image bytes'], 'reference.png', { type: 'image/png' })

function Harness() {
  const upload = useAgentAttachmentUpload('attachment-user', uploaded, busyChanged)
  useLayoutEffect(() => {
    current = upload
  })
  return null
}

async function render(inCanvas = false) {
  const editor = createCanvasEditor([], client)
  const controller = new CanvasSaveController(editor, 'attachment-user', 'canvas', () => {})
  const beforeOperation = vi.spyOn(controller, 'beforeOperation')
  const flush = vi.spyOn(controller, 'flush')
  const content = inCanvas
    ? createElement(
        EditorContext.Provider,
        { value: editor },
        createElement(
          PersistenceContext.Provider,
          {
            value: {
              controller,
              status: { mode: 'saved', message: '', localSaved: true, hasRecovery: false },
            },
          },
          createElement(Harness),
        ),
      )
    : createElement(Harness)
  await act(async () => {
    root.render(createElement(QueryClientProvider, { client }, content))
  })
  return { editor, beforeOperation, flush }
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.resetAllMocks()
  client = new QueryClient()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  vi.mocked(uploadAgentImage).mockResolvedValue(asset)
})
afterEach(async () => {
  await act(async () => root.unmount())
  client.clear()
  host.remove()
  vi.restoreAllMocks()
})

describe('Agent attachment uploads', () => {
  it.each([false, true])('uploads only a message attachment (canvas: %s)', async (inCanvas) => {
    const { editor, beforeOperation, flush } = await render(inCanvas)
    const before = editor.snapshot()
    await act(async () => current.choose(file()))
    expect(uploadAgentImage).toHaveBeenCalledTimes(1)
    expect(uploaded).toHaveBeenCalledExactlyOnceWith({ type: 'image', assetId: asset.id })
    expect(editor.snapshot()).toEqual(before)
    expect(beforeOperation).not.toHaveBeenCalled()
    expect(flush).not.toHaveBeenCalled()
    expect(current.pending).toBe(false)
    expect(busyChanged.mock.calls).toEqual([[true], [false]])
  })

  it('keeps a failed upload pending and retries the same request and file explicitly', async () => {
    await render(true)
    vi.mocked(uploadAgentImage).mockRejectedValueOnce(new Error('上传失败'))
    await act(async () => current.choose(file()))
    const original = vi.mocked(uploadAgentImage).mock.calls[0]
    expect(current.error).toBe('上传失败')
    expect(current.pending).toBe(true)
    expect(uploaded).not.toHaveBeenCalled()
    expect(busyChanged).toHaveBeenCalledExactlyOnceWith(true)
    await act(async () => current.choose(file()))
    expect(uploadAgentImage).toHaveBeenCalledTimes(1)
    await act(async () => current.retry())
    expect(vi.mocked(uploadAgentImage).mock.calls[1]).toEqual(original)
    expect(current.error).toBe('')
    expect(current.pending).toBe(false)
    expect(uploaded).toHaveBeenCalledTimes(1)
  })

  it('cancels a failed upload without inserting an attachment', async () => {
    await render(true)
    vi.mocked(uploadAgentImage).mockRejectedValueOnce(new Error('上传失败'))
    await act(async () => current.choose(file()))
    const signal = vi.mocked(uploadAgentImage).mock.calls[0][2]
    await act(async () => current.cancel())
    expect(signal?.aborted).toBe(true)
    expect(current.pending).toBe(false)
    expect(current.error).toBe('')
    expect(uploaded).not.toHaveBeenCalled()
    expect(busyChanged).toHaveBeenLastCalledWith(false)
  })
})
