// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '@opengencanvas/ui/components/ui/toast-provider'
import { ReactFlowProvider } from '@xyflow/react'
import { EditorContext, PersistenceContext } from '@/pages/canvas/components/context'
import { ImageGenerationHistory } from '@/pages/canvas/components/nodes/image/history'
import { ImageGenerationContext } from '@/pages/canvas/components/nodes/image/execution-context'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import type { CanvasSaveController } from '@/pages/canvas/editor/save-controller'
import type { ImageTask } from '@opengencanvas/client/types/image-generation'

let host: HTMLDivElement
let root: Root
const refresh = vi.fn<() => void>()

function task(id: string, canvasId: string, kind: 'image' | 'video' = 'image'): ImageTask {
  return {
    id,
    canvasId,
    kind,
    requestId: id,
    nodeId: id,
    modelId: 'model',
    modelName: id,
    templateRevision: '1',
    prompt: `提示词 ${id}`,
    parameters: { aspectRatio: '1:1' },
    inputAssetIds: [],
    status: 'succeeded',
    progress: 100,
    errorCode: '',
    createdAt: '2026-11-05T09:00:00Z',
    updatedAt: '2026-11-05T09:00:00Z',
    result: {
      id: `asset-${id}`,
      url: `/media/${id}.png`,
      width: 512,
      height: 512,
      contentType: 'image/png',
      byteSize: 1024,
      createdAt: '2026-11-05T09:00:00Z',
    },
  }
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  }))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
      unobserve() {}
    },
  )
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  refresh.mockClear()
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

function button(label: string) {
  return document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!
}
async function click(element: HTMLElement) {
  await act(async () => {
    element.focus()
    element.click()
  })
}
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 250))
  })
}

async function mount(writable = false) {
  const editor = createCanvasEditor()
  editor.session.setState({ writable })
  editor.images.receiveTasks([
    task('本项目图片', 'current'),
    task('其他项目视频', 'other', 'video'),
  ])
  const controller = {
    canvasId: 'current',
    beforeOperation: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
    flush: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
    rejectExternalWrite: vi.fn<(cause: unknown) => Promise<void>>().mockResolvedValue(undefined),
  }
  await act(async () =>
    root.render(
      <ToastProvider modalErrors>
        <ReactFlowProvider>
          <EditorContext.Provider value={editor}>
            <PersistenceContext.Provider
              value={{
                controller: controller as unknown as CanvasSaveController,
                status: { mode: 'saved', message: '', localSaved: false, hasRecovery: false },
              }}
            >
              <ImageGenerationContext.Provider
                value={{ submit: vi.fn<() => Promise<void>>(), refresh, error: '' }}
              >
                <ImageGenerationHistory />
              </ImageGenerationContext.Provider>
            </PersistenceContext.Provider>
          </EditorContext.Provider>
        </ReactFlowProvider>
      </ToastProvider>,
    ),
  )
  await click(button('生成记录'))
  await settle()
  return { editor, controller }
}

it('filters projects and media, opens details only on click, and keeps readonly actions disabled', async () => {
  await mount()
  expect(refresh).toHaveBeenCalledTimes(1)
  const asset = button('查看图片详情：本项目图片')
  expect(asset).not.toBeNull()
  expect(button('查看视频详情：其他项目视频')).toBeNull()
  await act(async () => asset.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })))
  expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1)
  expect(button('添加到画布').disabled).toBe(true)
  expect(document.querySelector('a[aria-label="下载素材"]')?.getAttribute('href')).toBe(
    '/media/本项目图片.png?download=1',
  )
  await click(asset)
  await settle()
  expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(2)
  expect(document.body.textContent).toContain('提示词 本项目图片')
  await click(button('关闭资产详情'))
  await settle()
  expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1)
  // Radix restores focus on the timer after the animated portal unmounts.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  expect(document.activeElement).toBe(asset)
  const allProjects = [...document.querySelectorAll<HTMLElement>('[role="tab"]')].find(
    (item) => item.textContent === '全部项目',
  )!
  await click(allProjects)
  expect(button('查看视频详情：其他项目视频')).not.toBeNull()
  const videos = document.querySelector<HTMLElement>('[data-tabs-value="video"]')!
  await click(videos)
  expect(button('查看图片详情：本项目图片')).toBeNull()
  expect(button('查看视频详情：其他项目视频')).not.toBeNull()
})

it('awaits save before closing, blocks duplicate actions, and retains a failed save for review', async () => {
  const { editor, controller } = await mount(true)
  const restore = vi.spyOn(editor.images, 'restoreTask').mockImplementation(() => {})
  let rejectSave!: (cause: Error) => void
  controller.flush.mockImplementationOnce(
    () =>
      new Promise((_, reject) => {
        rejectSave = reject
      }),
  )
  await click(button('添加到画布'))
  expect(restore).toHaveBeenCalledTimes(1)
  expect(button('关闭生成记录').disabled).toBe(true)
  expect(button('添加到画布').disabled).toBe(true)
  await act(async () => rejectSave(new Error('保存失败')))
  expect(document.querySelector('[role="dialog"]')).not.toBeNull()
  const feedback = document.querySelector<HTMLElement>('[role="alertdialog"]')!
  expect(feedback.textContent).toContain('保存失败')
  await click(feedback.querySelector('button')!)
  await settle()
  expect(document.querySelector('[role="alertdialog"]')).toBeNull()
  expect(document.querySelector('[role="dialog"]')).not.toBeNull()
  expect(controller.rejectExternalWrite).toHaveBeenCalledTimes(1)
  expect(button('关闭生成记录').disabled).toBe(false)
})
