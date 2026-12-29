// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { EditorContext, PersistenceContext } from '@/pages/canvas/components/context'
import { ScriptAssetImageCell } from '@/pages/canvas/components/nodes/script/asset-image-cell'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import { scriptImageDragType } from '@/pages/canvas/editor/script/image-binding'
import type { CanvasSaveController } from '@/pages/canvas/editor/save-controller'
import type { ImageAsset } from '@opengencanvas/client/types/image-generation'

let root: Root, host: HTMLDivElement, cleanup: (() => void) | undefined
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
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
  cleanup?.()
  host.remove()
  vi.unstubAllGlobals()
})
function cell() {
  return host.querySelector<HTMLButtonElement>('button[aria-label="镜头参考帧"]')!
}
async function drag(type: 'dragenter' | 'drop', payload: Record<string, unknown>) {
  await act(async () => {
    const event = new Event(type, { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'dataTransfer', {
      value: {
        types: [scriptImageDragType],
        getData: () => JSON.stringify(payload),
        dropEffect: 'copy',
      },
    })
    cell().dispatchEvent(event)
  })
}
async function fixture(roleImage = false) {
  const editor = createCanvasEditor(),
    assetId = crypto.randomUUID()
  cleanup = () => editor.queryClient.clear()
  editor.commands.add('script', { x: 0, y: 0 })
  const node = editor.read().nodes[0],
    shotId = node.data.script!.shots[0].id
  const image: ImageAsset = {
    id: crypto.randomUUID(),
    contentType: 'image/png',
    width: 32,
    height: 32,
    byteSize: 20,
    url: '/api/v1/image-assets/authorized',
    createdAt: '2026-11-01T00:00:00Z',
  }
  editor.commands.setScript(node.id, {
    ...node.data.script!,
    shots: node.data.script!.shots.map((shot) => ({
      ...shot,
      assetIds: roleImage ? [assetId] : [],
    })),
    assets: [{ id: assetId, kind: 'character', name: '旅人', description: '', assetId: image.id }],
  })
  const saved = editor.snapshot().nodes[0]
  editor.receiveScriptAssets([{ ...saved, scriptAssets: [image] }])
  const flush = vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
    rejectExternalWrite = vi.fn<CanvasSaveController['rejectExternalWrite']>()
  const controller = { flush, rejectExternalWrite } as unknown as CanvasSaveController
  await act(async () =>
    root.render(
      <EditorContext value={editor}>
        <PersistenceContext
          value={{
            controller,
            status: { mode: 'saved', message: '', localSaved: true, hasRecovery: false },
          }}
        >
          <ScriptAssetImageCell
            nodeId={node.id}
            shotId={shotId}
            assetId={roleImage ? assetId : undefined}
            label="镜头参考帧"
          />
        </PersistenceContext>
      </EditorContext>,
    ),
  )
  return {
    editor,
    node,
    image,
    shotId,
    assetId,
    flush,
    payload: { nodeId: node.id, assetId, mediaId: image.id },
    read: () => editor.read().nodes.find((n) => n.id === node.id)!.data.script!,
  }
}

it('copies a real role image into the reference frame through the normal save controller', async () => {
  const f = await fixture()
  await drag('dragenter', f.payload)
  await drag('drop', f.payload)
  expect(f.flush).toHaveBeenCalledOnce()
  expect(f.read().shots[0].referenceFrame?.assetId).toBe(f.image.id)
  expect(f.read().assets[0].assetId).toBe(f.image.id)
  expect(JSON.stringify(f.editor.snapshot())).not.toContain(f.image.url)
  expect(cell().querySelector('img')?.src).toContain('/api/v1/image-assets/authorized')
})

it('rejects a forged or changed source instead of accepting a dropped URL or stale identity', async () => {
  const f = await fixture()
  await drag('drop', {
    ...f.payload,
    mediaId: crypto.randomUUID(),
    url: 'https://untrusted.test/image.png',
  })
  expect(host.textContent).toContain('来源图片已经更新')
  expect(f.flush).not.toHaveBeenCalled()
  expect(f.read().shots[0].referenceFrame).toBeUndefined()
  await drag('drop', { ...f.payload, nodeId: crypto.randomUUID() })
  expect(host.textContent).toContain('来源脚本已删除')
  expect(f.flush).not.toHaveBeenCalled()
})

it('keeps the local image draft and reports a failed save, while read-only drops do nothing', async () => {
  const f = await fixture()
  f.flush.mockRejectedValue(new Error('保存网络失败'))
  await drag('drop', f.payload)
  expect(host.textContent).toContain('保存网络失败')
  expect(f.read().shots[0].referenceFrame?.assetId).toBe(f.image.id)
  await act(async () => f.editor.commands.setWritable(false))
  await drag('drop', f.payload)
  expect(f.flush).toHaveBeenCalledOnce()
})

it('clears only this shot character image and can restore the shared image through saved controls', async () => {
  const f = await fixture(true)
  expect(cell().querySelector('img')).not.toBeNull()
  await act(async () =>
    host.querySelector<HTMLButtonElement>('button[aria-label="移除镜头参考帧"]')!.click(),
  )
  expect(f.read().shots[0].characterImages![f.assetId]).toBeNull()
  expect(f.read().assets[0].assetId).toBe(f.image.id)
  expect(cell().querySelector('img')).toBeNull()
  await act(async () =>
    host.querySelector<HTMLButtonElement>('button[aria-label="镜头参考帧使用共享图"]')!.click(),
  )
  expect(f.read().shots[0].characterImages).toBeUndefined()
  expect(cell().querySelector('img')).not.toBeNull()
  expect(f.flush).toHaveBeenCalledTimes(2)
})
