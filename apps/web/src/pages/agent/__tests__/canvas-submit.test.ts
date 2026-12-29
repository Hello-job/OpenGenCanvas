import { describe, expect, it } from 'vitest'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import { builtinModels } from '@tests/fixtures/models'
import { selectModel } from '@opengencanvas/client/lib/models/parameters'
import { validateCanvasReplay } from '@/pages/agent/components/canvas/canvas-submit'
import type { AgentMediaRequest } from '@opengencanvas/client/types/agent'

function fixture() {
  const model = { ...builtinModels[0], id: crypto.randomUUID(), maxImages: 4, minImages: 0 }
  const editor = createCanvasEditor([model])
  const source = crypto.randomUUID(),
    target = crypto.randomUUID()
  const asset = {
    id: crypto.randomUUID(),
    contentType: 'image/png' as const,
    width: 256,
    height: 256,
    byteSize: 100,
    createdAt: new Date().toISOString(),
    url: '/fixture.png',
  }
  editor.commands.insertNode({
    id: source,
    type: 'image',
    schemaVersion: 1,
    name: '商品',
    position: { x: 0, y: 0 },
    data: { text: '', prompt: '', result: asset },
  })
  const settings = selectModel(undefined, model)
  editor.commands.insertNode(
    {
      id: target,
      type: 'image',
      schemaVersion: 1,
      name: '套图',
      position: { x: 500, y: 0 },
      data: { text: '', prompt: '商品主图', generation: settings },
    },
    source,
  )
  const request = {
    kind: 'image',
    prompt: '商品主图',
    modelId: model.id,
    modelRevision: model.revision,
    parameters: settings.parameters,
  } as AgentMediaRequest
  return { editor, target, source, asset, request }
}
describe('recovered canvas submission', () => {
  it('requires current editing rights and unchanged saved inputs', () => {
    const f = fixture()
    expect(() => validateCanvasReplay(f.editor, f.request, f.target)).not.toThrow()
    f.editor.commands.setWritable(false)
    expect(() => validateCanvasReplay(f.editor, f.request, f.target)).toThrow('画布不可编辑')
    f.editor.commands.setWritable(true)
    f.editor.commands.edit(f.target, '用户的新输入')
    expect(() => validateCanvasReplay(f.editor, f.request, f.target)).toThrow('内容已修改')
    f.editor.commands.removeNodes([f.target])
    expect(() => validateCanvasReplay(f.editor, f.request, f.target)).toThrow('节点已删除')
  })
  it('merges frozen style references with wired images for manual approval and replay', () => {
    const f = fixture()
    const styles = [crypto.randomUUID(), crypto.randomUUID()]
    const proposal = {
      ...f.request,
      canvasOperationId: crypto.randomUUID(),
      styleReferenceAssetIds: styles,
      inputAssetIds: [f.asset.id, ...styles],
    }
    expect(() => validateCanvasReplay(f.editor, proposal, f.target)).not.toThrow()
    f.editor.commands.removeNodes([f.source])
    expect(() => validateCanvasReplay(f.editor, proposal, f.target)).toThrow('内容已修改')
    expect(() =>
      validateCanvasReplay(f.editor, { ...proposal, inputAssetIds: styles }, f.target),
    ).not.toThrow()
  })
  it('rejects mismatched parameters and an already bound newer task', () => {
    const f = fixture()
    expect(() =>
      validateCanvasReplay(
        f.editor,
        { ...f.request, parameters: { ...f.request.parameters, extra: 'x' } },
        f.target,
      ),
    ).toThrow('内容已修改')
    f.editor.images.state.setState({ nodeTasks: { [f.target]: crypto.randomUUID() } })
    expect(() => validateCanvasReplay(f.editor, f.request, f.target)).toThrow('内容已修改')
  })
})
