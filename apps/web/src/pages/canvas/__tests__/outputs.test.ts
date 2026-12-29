import { describe, expect, it } from 'vitest'
import { reconcileResults } from '@/pages/canvas/editor/image/task-cache'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import { serializeCanvas, restoreCanvas } from '@/pages/canvas/editor/persistence'
import { builtinModels } from '@tests/fixtures/models'
import type { ImageTask, ImageAsset } from '@opengencanvas/client/types/image-generation'

describe('selected image output persistence', () => {
  const asset = (id: string): ImageAsset => ({
    id,
    url: `/api/v1/image-assets/${id}`,
    contentType: 'image/png',
    byteSize: 100,
    width: 512,
    height: 512,
    createdAt: '2026-10-30T00:00:00Z',
  })
  const base = asset('b8200000-0000-4000-8000-000000000001'),
    first = asset('b8200000-0000-4000-8000-000000000002'),
    second = asset('b8200000-0000-4000-8000-000000000003')
  const task = {
    id: 'b8200000-0000-4000-8000-000000000004',
    kind: 'image',
    status: 'succeeded',
    result: first,
    imageOperation: { kind: 'cutout', sourceAssetId: base.id },
    outputs: [base, first, second].map((value, index) => ({
      id: value.id,
      index,
      role: index === 0 ? 'base' : 'foreground',
      name: '',
      zIndex: index,
      asset: value,
    })),
  } as ImageTask
  it('persists the active foreground, resists polling, and restores it after refresh', () => {
    const editor = createCanvasEditor(builtinModels)
    editor.commands.add('image', { x: 0, y: 0 })
    const id = editor.read().nodes[0].id
    editor.images.acceptTask(id, task)
    editor.commands.selectImageOutput(id, task.id, second.id)
    expect(editor.read().nodes[0].data.result?.id).toBe(second.id)
    const document = { nodes: editor.read().nodes, edges: [] }
    expect(reconcileResults(document, { [id]: task.id }, { [task.id]: task })).toBe(document)
    const saved = serializeCanvas(editor.read(), { [id]: task.id })
    const restored = restoreCanvas(saved)
    expect(restored.nodes[0].data.outputSelection).toEqual({ taskId: task.id, assetId: second.id })
    expect(restored.nodes[0].data.result?.id).toBe(second.id)
    editor.commands.undo()
    expect(editor.read().nodes[0].data.result?.id).toBe(first.id)
    editor.commands.redo()
    expect(editor.read().nodes[0].data.result?.id).toBe(second.id)
  })
  it('does not select the base as a cutout or write in a read-only session', () => {
    const editor = createCanvasEditor(builtinModels)
    editor.commands.add('image', { x: 0, y: 0 })
    const id = editor.read().nodes[0].id
    editor.images.acceptTask(id, task)
    editor.commands.selectImageOutput(id, task.id, base.id)
    expect(editor.read().nodes[0].data.result?.id).toBe(first.id)
    editor.commands.setWritable(false)
    editor.commands.selectImageOutput(id, task.id, second.id)
    expect(editor.read().nodes[0].data.result?.id).toBe(first.id)
  })
  it('does not turn a server-owned completion into a browser canvas write', () => {
    const editor = createCanvasEditor(builtinModels)
    editor.commands.add('image', { x: 0, y: 0 })
    const id = editor.read().nodes[0].id
    const serverTask: ImageTask = { ...task, nodeId: id, canvasWriteOwner: 'server' }
    const before = editor.read().nodes[0]
    editor.images.acceptTask(id, serverTask)
    expect(editor.read().nodes[0]).toBe(before)
    expect(editor.read().nodes[0].data.result).toBeUndefined()
    expect(editor.images.read().tasks[task.id].result?.id).toBe(first.id)
  })
})
