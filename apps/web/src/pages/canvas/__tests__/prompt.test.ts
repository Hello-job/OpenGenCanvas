import { describe, expect, it } from 'vitest'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import { builtinModels } from '@tests/fixtures/models'
import { promptParts, promptReferences, referenceIssue } from '@/pages/canvas/editor/prompt'
import { fromPromptContent, toPromptContent } from '@/pages/canvas/editor/prompt-content'
import { imageInput } from '@/pages/canvas/editor/image/generation'
import { canvasDiff, restoreCanvas } from '@/pages/canvas/editor/persistence'
import { cloneGraph } from '@/pages/canvas/editor/selection'
import type { CanvasNode } from '@/pages/canvas/editor/document'

function fixture() {
  const model = { ...builtinModels[0], maxImages: 2, maxVideos: 0 }
  const editor = createCanvasEditor([model])
  editor.commands.add('image', { x: 500, y: 0 })
  const target = editor.read().selectedId!
  editor.commands.setModel(target, model.id)
  const sources: CanvasNode[] = [0, 1, 2].map((index) => ({
    id: crypto.randomUUID(),
    type: 'image',
    schemaVersion: 1,
    name: `资源 ${index}`,
    position: { x: 0, y: index * 300 },
    data: {
      text: '',
      prompt: '',
      result: {
        id: crypto.randomUUID(),
        url: `/api/v1/image-assets/${index}`,
        contentType: 'image/png',
        width: 640,
        height: 360,
        byteSize: 100,
        createdAt: new Date().toISOString(),
      },
    },
  }))
  editor.document.setState({ nodes: [...editor.read().nodes, ...sources] })
  const ref = (index: number) => ({ type: 'reference' as const, nodeId: sources[index].id })
  const text = (value: string) => ({ type: 'text' as const, text: value })
  return {
    editor,
    model,
    target,
    sources,
    ref,
    text,
    node: () => editor.read().nodes.find((node) => node.id === target)!,
  }
}

describe('structured canvas prompts', () => {
  it('renders old automatic reference prefixes inline without rewriting saved or typed breaks', () => {
    const f = fixture()
    const prefix = [f.ref(0), f.text(' '), f.ref(1)]
    const body = '以参考图为起点\n第二个镜头'
    f.editor.commands.editPrompt(f.target, [...prefix, f.text('\n'), f.text(body)])
    const refs = promptReferences(f.editor.read(), f.target)
    const content = toPromptContent(promptParts(f.node(), refs), refs)
    expect(content.content).toHaveLength(2)
    expect(fromPromptContent(content)).toEqual([...prefix, f.text(' ' + body)])
    expect(f.node().data.prompt).toBe('[image 1] [image 2]\n' + body)
    const typed = [...prefix, f.text('\n' + body)]
    f.editor.commands.editPrompt(f.target, typed)
    expect(promptParts(f.node(), refs)).toEqual(typed)
  })
  it('does not create a dirty empty document on editor mount or clear', () => {
    const f = fixture()
    const before = f.editor.snapshot()
    f.editor.commands.editPrompt(f.target, [])
    expect(
      canvasDiff(before, f.editor.snapshot(), { sessionId: crypto.randomUUID(), generation: 1 }, 0),
    ).toBeNull()
    f.editor.commands.editPrompt(f.target, [f.ref(0)])
    f.editor.commands.editPrompt(f.target, [])
    expect(
      f.editor.snapshot().nodes.find((node) => node.id === f.target)?.data.promptParts,
    ).toBeUndefined()
  })
  it('shares one edge and input between repeated mentions, removing only the final occurrence', () => {
    const f = fixture()
    f.editor.commands.editPrompt(f.target, [f.ref(0), f.text(' and '), f.ref(0)])
    expect(f.node().data.prompt).toBe('[image 1] and [image 1]')
    expect(f.editor.read().edges).toHaveLength(1)
    f.editor.commands.editPrompt(f.target, [f.ref(0)])
    expect(f.editor.read().edges).toHaveLength(1)
    f.editor.commands.editPrompt(f.target, [f.text('new')])
    expect(f.editor.read().edges).toHaveLength(0)
  })
  it('renumbers every mention while sending asset IDs in the same sorted order', () => {
    const f = fixture()
    f.editor.commands.editPrompt(f.target, [
      f.ref(0),
      f.text(' uses '),
      f.ref(1),
      f.text(' and '),
      f.ref(0),
    ])
    f.editor.commands.reorderReferences(f.target, [f.sources[1].id, f.sources[0].id])
    const input = imageInput(f.editor.read(), [f.model], f.target)
    expect(input.prompt).toBe('[image 2] uses [image 1] and [image 2]')
    expect(input.inputAssetIds).toEqual([
      f.sources[1].data.result!.id,
      f.sources[0].data.result!.id,
    ])
    f.editor.commands.undo()
    expect(f.node().data.prompt).toBe('[image 1] uses [image 2] and [image 1]')
    f.editor.commands.redo()
    expect(f.node().data.prompt).toBe(input.prompt)
  })
  it('removes tokens when deleting an edge or its source, with atomic undo', () => {
    const f = fixture()
    f.editor.commands.editPrompt(f.target, [f.ref(0), f.text(' scene '), f.ref(1)])
    const edge = f.editor.read().edges[0]
    f.editor.commands.removeEdges([edge.id])
    expect(f.node().data.prompt).toBe(' scene [image 1]')
    f.editor.commands.undo()
    expect(f.editor.read().edges).toHaveLength(2)
    expect(f.node().data.promptParts).toHaveLength(3)
    f.editor.commands.removeNodes([f.sources[0].id])
    expect(f.node().data.prompt).toBe(' scene [image 1]')
  })
  it('preserves the sorted survivors when a third reference is deleted', () => {
    const f = fixture()
    const model = { ...f.model, maxImages: 3 }
    f.editor.commands.setCatalog([model])
    f.editor.commands.editPrompt(f.target, [
      f.ref(0),
      f.text(' / '),
      f.ref(1),
      f.text(' / '),
      f.ref(2),
    ])
    f.editor.commands.reorderReferences(f.target, [
      f.sources[2].id,
      f.sources[0].id,
      f.sources[1].id,
    ])
    f.editor.commands.removeEdges(
      f.editor
        .read()
        .edges.filter((edge) => edge.source === f.sources[1].id)
        .map((edge) => edge.id),
    )
    const input = imageInput(f.editor.read(), [model], f.target)
    expect(input.inputAssetIds).toEqual([
      f.sources[2].data.result!.id,
      f.sources[0].data.result!.id,
    ])
    expect(input.prompt).toBe('[image 2] /  / [image 1]')
    f.editor.commands.undo()
    expect(promptReferences(f.editor.read(), f.target).map((ref) => ref.node.id)).toEqual([
      f.sources[2].id,
      f.sources[0].id,
      f.sources[1].id,
    ])
  })
  it('keeps edge orders unique when deleting a mention and reconnecting the source manually', () => {
    const f = fixture()
    f.editor.commands.setCatalog([{ ...f.model, maxImages: 3 }])
    f.editor.commands.editPrompt(f.target, [f.ref(0), f.ref(1), f.ref(2)])
    f.editor.commands.editPrompt(f.target, [f.ref(1), f.ref(2)])
    f.editor.commands.connect(f.sources[0].id, f.target)
    const edges = f.editor.read().edges
    expect(edges).toHaveLength(3)
    expect(new Set(edges.map((edge) => edge.order)).size).toBe(3)
    expect(promptReferences(f.editor.read(), f.target).map((ref) => ref.node.id)).toEqual([
      f.sources[1].id,
      f.sources[2].id,
      f.sources[0].id,
    ])
  })
  it('appends manual connections after restored edge orders with gaps', () => {
    const f = fixture()
    f.editor.commands.setCatalog([{ ...f.model, maxImages: 3 }])
    f.editor.commands.editPrompt(f.target, [f.ref(0), f.ref(1)])
    f.editor.document.setState({
      edges: f.editor.read().edges.map((edge, index) => ({ ...edge, order: index * 2 })),
    })
    f.editor.commands.connect(f.sources[2].id, f.target)
    expect(f.editor.read().edges.map((edge) => edge.order)).toEqual([0, 2, 3])
    expect(promptReferences(f.editor.read(), f.target).map((ref) => ref.node.id)).toEqual(
      f.sources.map((source) => source.id),
    )
  })
  it('keeps legacy text literal and round trips multiline rich content without HTML or URLs', () => {
    const f = fixture()
    f.editor.commands.edit(f.target, '<b>[image 1]</b>\n@literal')
    const plain = promptParts(f.node())
    expect(fromPromptContent(toPromptContent(plain, []))).toEqual(plain)
    f.editor.commands.editPrompt(f.target, [f.text('第一行\n'), f.ref(0), f.text('\n\n最后一行')])
    const parts = f.node().data.promptParts!
    expect(
      fromPromptContent(toPromptContent(parts, promptReferences(f.editor.read(), f.target))),
    ).toEqual(parts)
    expect(JSON.stringify(parts)).not.toContain('/api/')
  })
  it('saves token positions and edge changes together and restores the source thumbnail', () => {
    const f = fixture()
    const base = f.editor.snapshot()
    f.editor.commands.editPrompt(f.target, [f.text('参考 '), f.ref(0)])
    const saved = f.editor.snapshot()
    const batch = canvasDiff(base, saved, { sessionId: crypto.randomUUID(), generation: 1 }, 0)!
    expect(batch.nodes.update[0].changes.data?.promptParts).toEqual(f.node().data.promptParts)
    expect(batch.edges.create).toHaveLength(1)
    const restored = restoreCanvas(saved)
    expect(restored.nodes.find((node) => node.id === f.target)?.data.promptParts).toEqual(
      f.node().data.promptParts,
    )
    expect(promptReferences(restored, f.target)[0].node.data.result?.id).toBe(
      f.sources[0].data.result!.id,
    )
  })
  it('remaps copied references and drops references outside a copied selection', () => {
    const f = fixture()
    f.editor.commands.editPrompt(f.target, [f.ref(0), f.text(' scene')])
    const cloned = cloneGraph(f.editor.read(), { x: 0, y: 0 })
    const target = cloned.nodes.find((node) => node.data.promptParts)!
    const part = target.data.promptParts![0]
    expect(part.type === 'reference' && part.nodeId).toBe(cloned.edges[0].source)
    const alone = cloneGraph({ nodes: [f.node()], edges: [] }, { x: 0, y: 0 })
    expect(alone.nodes[0].data.prompt).toBe(' scene')
  })
  it('rejects unsupported, over-limit, unavailable, duplicate-asset and cyclic references without partial edits', () => {
    const f = fixture()
    f.editor.commands.editPrompt(f.target, [f.ref(0), f.ref(1)])
    const before = f.editor.snapshot()
    expect(() => f.editor.commands.editPrompt(f.target, [f.ref(0), f.ref(1), f.ref(2)])).toThrow(
      '最多引用 2',
    )
    expect(f.editor.snapshot()).toEqual(before)
    expect(
      referenceIssue(f.editor.read(), f.target, f.sources[0], { ...f.model, maxImages: 0 }),
    ).toBe('模型不支持此类素材')
    expect(
      referenceIssue(
        f.editor.read(),
        f.target,
        { ...f.sources[2], data: { text: '', prompt: '' } },
        f.model,
      ),
    ).toBe('节点尚无可用素材')
    expect(
      referenceIssue(
        f.editor.read(),
        f.target,
        { ...f.sources[2], data: f.sources[0].data },
        f.model,
      ),
    ).toBe('此素材已引用')
    f.editor.commands.setWritable(false)
    f.editor.commands.editPrompt(f.target, [])
    expect(f.editor.snapshot()).toEqual(before)
  })
  it('preserves existing mentions after a model shrinks its limits and blocks generation', () => {
    const f = fixture()
    f.editor.commands.editPrompt(f.target, [f.ref(0), f.ref(1)])
    expect(() => imageInput(f.editor.read(), [{ ...f.model, maxImages: 1 }], f.target)).toThrow(
      '最多引用 1',
    )
    expect(f.node().data.promptParts).toHaveLength(2)
  })
  it('uses a newly selected model limit without deleting the existing draft', () => {
    const f = fixture()
    const smaller = { ...f.model, id: 'smaller-model', maxImages: 1 }
    f.editor.commands.setCatalog([f.model, smaller])
    f.editor.commands.editPrompt(f.target, [f.ref(0), f.ref(1)])
    f.editor.commands.setModel(f.target, smaller.id)
    expect(f.node().data.promptParts).toHaveLength(2)
    expect(referenceIssue(f.editor.read(), f.target, f.sources[2], smaller)).toBe(
      '最多引用 1 个图片',
    )
    expect(() => imageInput(f.editor.read(), f.editor.read().catalog, f.target)).toThrow(
      '最多引用 1',
    )
    f.editor.commands.editPrompt(f.target, [f.ref(1)])
    expect(imageInput(f.editor.read(), f.editor.read().catalog, f.target).inputAssetIds).toEqual([
      f.sources[1].data.result!.id,
    ])
  })
  it.each([0, undefined])(
    'refuses undeclared image capacity (%s) in both picker and generation',
    (maxImages) => {
      const f = fixture()
      f.editor.commands.editPrompt(f.target, [f.ref(0)])
      const model = { ...f.model, maxImages }
      expect(referenceIssue(f.editor.read(), f.target, f.sources[1], model)).toBe(
        '模型不支持此类素材',
      )
      expect(() => imageInput(f.editor.read(), [model], f.target)).toThrow('该模型不支持参考图')
    },
  )
  it('numbers mixed video and image references independently and sends each input type in order', () => {
    const f = fixture()
    const model = { ...f.model, kind: 'video' as const, maxVideos: 1 }
    f.editor.commands.setCatalog([model])
    f.editor.document.setState({
      nodes: f.editor.read().nodes.map((node) =>
        node.id === f.target
          ? { ...node, type: 'video' }
          : node.id === f.sources[1].id
            ? {
                ...node,
                type: 'video',
                data: {
                  ...node.data,
                  result: { ...node.data.result!, contentType: 'video/mp4' },
                },
              }
            : node,
      ),
    })
    f.editor.commands.editPrompt(f.target, [f.ref(1), f.text(' matches '), f.ref(0)])
    f.editor.commands.reorderReferences(f.target, [f.sources[0].id, f.sources[1].id])
    const input = imageInput(f.editor.read(), [model], f.target)
    expect(input.prompt).toBe('[video 1] matches [image 1]')
    expect(input.inputAssetIds).toEqual([f.sources[0].data.result!.id])
    expect(input.inputVideoAssetIds).toEqual([f.sources[1].data.result!.id])
  })
})

it('renders existing numbered image mentions without writing on read, and keeps identity on reorder', () => {
  const f = fixture()
  f.editor.commands.connect(f.sources[0].id, f.target)
  f.editor.commands.connect(f.sources[1].id, f.target)
  f.editor.commands.edit(f.target, 'Image 1 主体，图2 配色，[image 9] 保持文字')
  const before = f.editor.snapshot()
  const refs = promptReferences(f.editor.read(), f.target)
  const parts = promptParts(f.node(), refs)
  expect(parts.filter((part) => part.type === 'reference')).toEqual([f.ref(0), f.ref(1)])
  expect(fromPromptContent(toPromptContent(parts, refs))).toEqual(parts)
  expect(f.editor.snapshot()).toEqual(before)
  f.editor.commands.reorderReferences(f.target, [f.sources[1].id, f.sources[0].id])
  expect(f.node().data.prompt).toBe('[image 2] 主体，[image 1] 配色，[image 9] 保持文字')
  expect(f.node().data.promptParts?.filter((part) => part.type === 'reference')).toEqual([
    f.ref(0),
    f.ref(1),
  ])
  f.editor.commands.undo()
  expect(f.node().data.prompt).toBe(before.nodes.find((node) => node.id === f.target)!.data.prompt)
})

it('removes the real binding when deleting an inferred mention from an old prompt', () => {
  const f = fixture()
  f.editor.commands.connect(f.sources[0].id, f.target)
  f.editor.commands.edit(f.target, '参考图1 的材质')
  const refs = promptReferences(f.editor.read(), f.target)
  expect(promptParts(f.node(), refs)[0]).toEqual(f.ref(0))
  f.editor.commands.editPrompt(f.target, [f.text('新的材质')])
  expect(f.editor.read().edges).toHaveLength(0)
  expect(f.node().data.prompt).toBe('新的材质')
})
