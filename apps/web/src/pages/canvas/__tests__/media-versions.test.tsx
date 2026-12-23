// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { useStore } from 'zustand'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ScriptVersionList } from '@/pages/canvas/components/nodes/script/media-versions'
import ScriptShotWorkspace from '@/pages/canvas/components/nodes/script/shot-workspace'
import { EditorContext } from '@/pages/canvas/components/context'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import { reconcileScriptMediaVersions } from '@/pages/canvas/editor/script/versions'
import { scriptOutputGraph } from '@/pages/canvas/editor/script/outputs'
import type { ScriptNodeController } from '@/pages/canvas/hooks/use-script-node'

let root: Root, host: HTMLDivElement, clear: () => void
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
  }))
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  clear?.()
  host.remove()
  vi.unstubAllGlobals()
})
function buttons(text: string) {
  return [...host.querySelectorAll('button')].filter((button) => button.textContent === text)
}
async function fixture(workspace = false) {
  const editor = createCanvasEditor()
  clear = () => editor.queryClient.clear()
  editor.commands.add('script', { x: 0, y: 0 })
  const id = editor.read().nodes[0].id
  const original = editor.read().nodes[0].data.script!
  editor.commands.setScript(id, {
    ...original,
    shots: [{ ...original.shots[0], description: '列车入站' }],
  })
  const source = editor.read().nodes[0]
  for (let i = 0; i < 2; i++) {
    const result = scriptOutputGraph(source, editor.read(), 'image', undefined, [], {
      grouped: true,
      promptMode: 'structured',
    })
    result.graph.nodes.find((node) => node.id === result.outputs[0])!.data.result = {
      id: crypto.randomUUID(),
      contentType: 'image/png',
      byteSize: 100,
      width: 320,
      height: 180,
      createdAt: `2026-11-02T0${i}:00:00Z`,
      url: `/api/v1/image-assets/fixture-${i}`,
    }
    editor.commands.insertGraph(result.graph, result.groupId)
  }
  editor.commands.setScriptView(id, reconcileScriptMediaVersions(source, editor.read().nodes)!)
  const beforeOperation = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
  const flush = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
  const fail = vi.fn<(error: unknown) => void>(),
    onClose = vi.fn<() => void>(),
    onBusyChange = vi.fn<(value: boolean) => void>(),
    openPanel = vi.fn<(value: string) => void>(),
    onChangeShot = vi.fn<(value: string) => void>(),
    setShotIds = vi.fn<(value: string[]) => void>(),
    setWorkspace = vi.fn<(value: string | null) => void>()
  function Harness() {
    const nodes = useStore(editor.document, (state) => state.nodes)
    const writable = useStore(editor.session, (state) => state.writable)
    const node = nodes.find((item) => item.id === id)!
    const c = {
      editor,
      node,
      nodes,
      doc: node.data.script!,
      writable,
      locked: !writable,
      busy: false,
      ai: { busy: false, catalog: { data: { available: false } } },
      promptBatch: { running: false },
      save: flush,
      error: '',
      update: (value: ScriptNodeController['doc']) => {
        editor.commands.setScript(id, value)
        return true
      },
      fail,
      openPanel,
      setShotIds,
      setWorkspace,
      persistence: { controller: { beforeOperation, flush } },
    } as unknown as ScriptNodeController
    if (workspace)
      return (
        <EditorContext value={editor}>
          <ScriptShotWorkspace
            controller={c}
            shotId={original.shots[0].id}
            onClose={onClose}
            onChangeShot={onChangeShot}
          />
        </EditorContext>
      )
    return (
      <ScriptVersionList
        c={c}
        shotId={original.shots[0].id}
        kind="image"
        onClose={onClose}
        onBusyChange={onBusyChange}
      />
    )
  }
  await act(async () => root.render(<Harness />))
  return {
    editor,
    id,
    shotId: original.shots[0].id,
    beforeOperation,
    flush,
    fail,
    onClose,
    onBusyChange,
    openPanel,
    setShotIds,
  }
}
it('saves an active version, locks controls during save and does not submit generation', async () => {
  const f = await fixture()
  let resolve!: () => void
  f.flush.mockImplementationOnce(
    () =>
      new Promise<void>((done) => {
        resolve = done
      }),
  )
  await act(async () => buttons('设为当前')[0].click())
  expect(f.onBusyChange).toHaveBeenLastCalledWith(true)
  expect(buttons('用于视频').every((button) => button.disabled)).toBe(true)
  expect(f.openPanel).not.toHaveBeenCalled()
  await act(async () => resolve())
  const node = f.editor.read().nodes.find((item) => item.id === f.id)!
  expect(node.data.scriptView!.activeVersions![0].imageVersionId).toBe(
    node.data.scriptView!.mediaVersions![0].id,
  )
  expect(f.onBusyChange).toHaveBeenLastCalledWith(false)
  expect(f.onClose).not.toHaveBeenCalled()
})
it('retains the selection and shows a failed save, without advancing to video', async () => {
  const f = await fixture()
  f.flush.mockRejectedValueOnce(new Error('连接中断，草稿保留'))
  await act(async () => buttons('用于视频')[0].click())
  const node = f.editor.read().nodes.find((item) => item.id === f.id)!
  expect(node.data.scriptView!.generator!.imageVersionIds![f.shotId]).toBe(
    node.data.scriptView!.mediaVersions![0].id,
  )
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('连接中断')
  expect(f.openPanel).not.toHaveBeenCalled()
  expect(f.onClose).not.toHaveBeenCalled()
  await act(async () => buttons('用于视频')[0].click())
  expect(f.openPanel).toHaveBeenCalledWith('video')
  expect(f.setShotIds).toHaveBeenCalledWith([f.shotId])
  expect(f.onClose).toHaveBeenCalledOnce()
})
it('revalidates editing permission after awaiting the save boundary', async () => {
  const f = await fixture()
  let resolve!: () => void
  f.beforeOperation.mockImplementationOnce(
    () =>
      new Promise<void>((done) => {
        resolve = done
      }),
  )
  await act(async () => buttons('设为当前')[0].click())
  await act(async () => {
    f.editor.session.setState({ writable: false })
    resolve()
  })
  expect(f.flush).not.toHaveBeenCalled()
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('只读')
  expect(buttons('用于视频').every((button) => button.disabled)).toBe(true)
})

it('lets a read-only single-shot viewer close without attempting a write', async () => {
  const f = await fixture(true)
  await act(async () => f.editor.commands.setWritable(false))
  const close = document.querySelector<HTMLButtonElement>('button[aria-label="关闭镜头"]')!
  expect(close.disabled).toBe(false)
  await act(async () => close.click())
  expect(f.onClose).toHaveBeenCalledOnce()
  expect(f.flush).not.toHaveBeenCalled()
})

it('keeps a failed single-shot close retryable and retains its error', async () => {
  const f = await fixture(true)
  f.flush.mockRejectedValueOnce(new Error('保存未完成'))
  const close = document.querySelector<HTMLButtonElement>('button[aria-label="关闭镜头"]')!
  await act(async () => close.click())
  expect(document.body.textContent).toContain('保存未完成')
  expect(close.disabled).toBe(false)
  expect(f.onClose).not.toHaveBeenCalled()
  await act(async () => close.click())
  expect(f.onClose).toHaveBeenCalledOnce()
})
