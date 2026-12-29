// @vitest-environment jsdom
import { act, createElement, useLayoutEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  EditorContext,
  PersistenceContext,
  ReferenceFocusContext,
} from '@/pages/canvas/components/context'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import { CanvasSaveController } from '@/pages/canvas/editor/save-controller'
import type { AgentMediaRequest } from '@opengencanvas/client/types/agent'
import { useAgentImageResult } from '@/pages/agent/hooks/use-agent-image-result'

const request = {
  id: 'request',
  modelName: '测试图片',
  prompt: '测试提示词',
  kind: 'image',
  canvasNodeId: 'target',
  canvasId: 'canvas',
  generation: {
    status: 'succeeded',
    result: {
      id: 'asset',
      url: '/api/v1/image-assets/asset',
      contentType: 'image/png',
      width: 640,
      height: 480,
    },
  },
} as AgentMediaRequest
let current: ReturnType<typeof useAgentImageResult>
let root: Root
let host: HTMLDivElement
let editor: ReturnType<typeof createCanvasEditor>
let controller: CanvasSaveController
const focus = vi.fn<(id: string) => void>()
function Harness() {
  const result = useAgentImageResult(request)
  useLayoutEffect(() => {
    current = result
  })
  return null
}
async function render(inCanvas = true) {
  await act(async () =>
    root.render(
      inCanvas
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
              createElement(
                ReferenceFocusContext.Provider,
                { value: focus },
                createElement(Harness),
              ),
            ),
          )
        : createElement(Harness),
    ),
  )
}
function insert(result: NonNullable<AgentMediaRequest['generation']>['result']) {
  editor.commands.insertNode({
    id: 'target',
    type: 'image',
    schemaVersion: 1,
    name: '图片',
    position: { x: 2000, y: 1000 },
    data: { text: '', prompt: '', result },
  })
}
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.useFakeTimers()
  vi.stubGlobal('requestAnimationFrame', (fn: () => void) => setTimeout(fn, 16))
  vi.stubGlobal('cancelAnimationFrame', clearTimeout)
  focus.mockClear()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  editor = createCanvasEditor([])
  controller = new CanvasSaveController(editor, 'user', 'canvas', () => {})
  vi.spyOn(controller, 'beforeOperation').mockResolvedValue({
    canvasId: 'canvas',
    canvasRevision: 1,
    sessionId: 'page',
    leaseGeneration: 1,
  })
  vi.spyOn(controller, 'flush').mockResolvedValue()
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})
describe('Agent image results', () => {
  it('preserves the saved viewport when reopening completed history', async () => {
    insert(request.generation!.result)
    await render()
    await act(async () => {
      vi.advanceTimersByTime(20)
    })
    expect(current.nodeId).toBe('target')
    expect(focus).not.toHaveBeenCalled()
  })
  it('waits for the actual result and focuses once across polling and remounts', async () => {
    insert(undefined)
    await render()
    expect(current.nodeId).toBeUndefined()
    await act(async () => {
      editor.document.setState((state) => ({
        nodes: state.nodes.map((node) => ({
          ...node,
          data: { ...node.data, result: request.generation!.result },
        })),
      }))
    })
    await act(async () => {
      vi.advanceTimersByTime(20)
    })
    expect(current.nodeId).toBe('target')
    expect(focus).toHaveBeenCalledExactlyOnceWith('target')
    await act(async () => root.render(null))
    await render()
    await act(async () => {
      vi.advanceTimersByTime(20)
    })
    expect(focus).toHaveBeenCalledTimes(1)
    await act(async () => editor.document.setState({ nodes: [] }))
    expect(current.nodeId).toBeUndefined()
    expect(editor.read().nodes).toEqual([])
  })
  it('adds only once, saves through the current controller, and focuses the inserted node', async () => {
    await render()
    await act(async () => {
      await Promise.all([current.add(), current.add()])
    })
    await act(async () => {
      vi.advanceTimersByTime(20)
    })
    expect(editor.read().nodes).toHaveLength(1)
    expect(editor.read().nodes[0].data.result?.id).toBe('asset')
    expect(controller.beforeOperation).toHaveBeenCalledTimes(1)
    expect(controller.flush).toHaveBeenCalledTimes(1)
    expect(focus).toHaveBeenCalledExactlyOnceWith('request')
    await act(async () => current.add())
    expect(editor.read().nodes).toHaveLength(1)
  })
  it('retains the node and reports save failure without duplicating on explicit retry', async () => {
    vi.mocked(controller.flush).mockRejectedValueOnce(new Error('保存未确认'))
    await render()
    await act(async () => current.add())
    expect(current.error).toBe('保存未确认')
    expect(editor.read().nodes).toHaveLength(1)
    await act(async () => current.add())
    expect(current.error).toBe('')
    expect(editor.read().nodes).toHaveLength(1)
  })
  it('does not insert when the lease or hydration changes while preparing', async () => {
    vi.mocked(controller.beforeOperation).mockImplementation(async () => {
      editor.session.setState({ hydration: 2 })
      return { canvasId: 'canvas', canvasRevision: 1, sessionId: 'page', leaseGeneration: 1 }
    })
    await render()
    await act(async () => current.add())
    expect(current.error).toBe('画布编辑资格已改变')
    expect(editor.read().nodes).toEqual([])
    expect(controller.flush).not.toHaveBeenCalled()
  })
  it('disables adding in readonly and standalone contexts', async () => {
    editor.commands.setWritable(false)
    await render()
    expect(current.writable).toBe(false)
    await act(async () => current.add())
    expect(editor.read().nodes).toEqual([])
    await render(false)
    expect(current.inCanvas).toBe(false)
    await act(async () => current.add())
    expect(editor.read().nodes).toEqual([])
  })
})
