import { describe, expect, it, vi } from 'vitest'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import { builtinModels } from '@tests/fixtures/models'
import { createCanvasContextOperation } from '@/pages/agent/components/canvas/canvas-context'
import type { AgentMediaOptions } from '@opengencanvas/client/types/agent'

function setup() {
  const model = {
    ...builtinModels[0],
    id: crypto.randomUUID(),
    maxImages: 4,
    minImages: 0,
    minVideos: 0,
  }
  const editor = createCanvasEditor([model])
  const asset = {
    id: crypto.randomUUID(),
    contentType: 'image/png' as const,
    width: 256,
    height: 256,
    byteSize: 100,
    createdAt: new Date().toISOString(),
    url: '/fixture.png',
  }
  const source = crypto.randomUUID()
  editor.commands.insertNode({
    id: source,
    type: 'image',
    schemaVersion: 1,
    name: '商品',
    position: { x: 10, y: 20 },
    data: { text: '', prompt: '', result: asset },
  })
  const scope = {
    canvasId: crypto.randomUUID(),
    canvasRevision: 3,
    sessionId: crypto.randomUUID(),
    leaseGeneration: 1,
  }
  const beforeOperation = vi.fn<() => Promise<typeof scope>>(async () => scope)
  const operation = createCanvasContextOperation(editor, { beforeOperation })
  const options: AgentMediaOptions = {
    permissionMode: 'automatic',
    referenceImageId: asset.id,
    image: { id: model.id, revision: model.revision },
  }
  return { editor, source, asset, scope, beforeOperation, operation, options }
}
describe('canvas context preparation', () => {
  it('flushes before reading current selection without creating placeholders', async () => {
    const f = setup()
    f.beforeOperation.mockRejectedValueOnce(new Error('offline'))
    await expect(f.operation.prepare()).rejects.toThrow('offline')
    const context = await f.operation.prepare()
    expect(context.canvasId).toBe(f.scope.canvasId)
    expect(context.selectedNodeIds).toEqual([f.source])
    expect(f.editor.read().nodes).toHaveLength(1)
    expect(f.editor.read().edges).toHaveLength(0)
  })
  it('uses the selection after a save and never recreates deleted nodes', async () => {
    const f = setup()
    f.beforeOperation.mockImplementationOnce(async () => {
      f.editor.commands.removeNodes([f.source])
      return f.scope
    })
    expect((await f.operation.prepare()).selectedNodeIds).toEqual([])
    expect(f.editor.read().nodes).toHaveLength(0)
    f.editor.commands.setWritable(false)
    await expect(f.operation.prepare()).rejects.toThrow('不可编辑')
  })
})
