import { describe, expect, it, vi } from 'vitest'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import { createNodeProjection, createEdgeProjection } from '@/pages/canvas/editor/flow-projection'
import { findNode } from '@/pages/canvas/editor/selectors'
import { builtinModels } from '@tests/fixtures/models'
import type { ImageTask } from '@opengencanvas/client/types/image-generation'
import type { CanvasNode } from '@/pages/canvas/editor/document'

function fixture(count = 3) {
  const editor = createCanvasEditor(builtinModels)
  const nodes: CanvasNode[] = Array.from({ length: count }, (_, index) => ({
    id: `node-${index}`,
    type: 'image',
    schemaVersion: 1,
    name: `Node ${index}`,
    position: { x: index * 600, y: 0 },
    data: { text: '', prompt: 'original' },
  }))
  editor.document.setState({ nodes })
  editor.commands.setModel(nodes[0].id, builtinModels[0].id)
  return editor
}
const presentation = { selectedId: null, measurements: {}, positions: {} }
const task = (id: string): ImageTask => ({
  id,
  nodeId: 'node-0',
  requestId: id,
  modelId: builtinModels[0].id,
  modelName: 'Fixture',
  templateRevision: builtinModels[0].revision,
  prompt: 'original',
  parameters: {},
  inputAssetIds: [],
  status: 'succeeded',
  progress: 100,
  errorCode: '',
  createdAt: '2026-10-23T00:00:00Z',
  updatedAt: '2026-10-23T00:00:00Z',
  result: {
    id,
    url: `/api/v1/image-assets/${id}`,
    width: 640,
    height: 360,
    byteSize: 100,
    contentType: 'image/png',
    createdAt: '2026-10-23T00:00:00Z',
  },
})

describe('editor ownership and incremental rendering', () => {
  it.each(['left-center', 'right-center'] as const)(
    'creates a linked node at the drop point with its %s anchor before publishing',
    (anchor) => {
      const catalog = builtinModels.map((model) => ({
        ...model,
        fields: model.fields.map((field) =>
          model.kind === 'image' && field.key === 'ratio' ? { ...field, default: '9:16' } : field,
        ),
      }))
      const editor = createCanvasEditor(catalog)
      const point = { x: 800, y: 400 }
      editor.commands.add('video', point)
      const peer = editor.read().selectedId!
      expect(editor.read().nodes[0].position).toEqual(point)
      const published: CanvasNode['position'][] = []
      const unsubscribe = editor.document.subscribe((state) => {
        published.push(state.nodes.at(-1)!.position)
      })
      editor.commands.add(
        'image',
        point,
        anchor === 'left-center' ? peer : undefined,
        anchor === 'right-center' ? peer : undefined,
        anchor,
      )
      unsubscribe()
      const added = editor.read().nodes.at(-1)!
      const expected = { x: anchor === 'right-center' ? 530 : 800, y: 160 }
      expect(published).toEqual([expected])
      expect(added.position).toEqual(expected)
      expect(editor.read().edges).toMatchObject([
        {
          source: anchor === 'left-center' ? peer : added.id,
          target: anchor === 'right-center' ? peer : added.id,
        },
      ])
      editor.commands.undo()
      expect(editor.read().nodes).toHaveLength(1)
      expect(editor.read().edges).toEqual([])
      editor.commands.redo()
      expect(editor.read().nodes.at(-1)!.position).toEqual(expected)
      expect(point).toEqual({ x: 800, y: 400 })
    },
  )
  it.each([100, 500, 1000])(
    'keeps Flow projection and unrelated nodes stable for %i nodes',
    (count) => {
      const editor = fixture(count),
        project = createNodeProjection()
      const before = editor.read(),
        view = project(before.nodes, presentation)
      editor.commands.edit('node-0', 'changed')
      const after = editor.read()
      expect(after.nodes[0]).not.toBe(before.nodes[0])
      for (let i = 1; i < count; i++) expect(findNode(after, `node-${i}`)).toBe(before.nodes[i])
      expect(project(after.nodes, presentation)).toBe(view)
      editor.commands.setParameter('node-0', 'ratio', '9:16')
      expect(project(editor.read().nodes, presentation)).toBe(view)
      editor.commands.move('node-0', { x: 80, y: 20 })
      const moved = project(editor.read().nodes, presentation)
      expect(moved[0]).not.toBe(view[0])
      for (let i = 1; i < count; i++) expect(moved[i]).toBe(view[i])
    },
  )
  it('does not publish document changes for selection, model refresh or task progress', () => {
    const editor = fixture(),
      listener = vi.fn<() => void>()
    editor.document.subscribe(listener)
    editor.commands.select('node-0')
    editor.commands.setCatalog(builtinModels)
    editor.images.acceptTask('node-0', {
      ...task('job'),
      status: 'processing',
      progress: 0,
      result: undefined,
    })
    editor.images.receiveTasks([
      { ...task('job'), status: 'processing', progress: 50, result: undefined },
    ])
    expect(listener).not.toHaveBeenCalled()
    expect(editor.images.read().tasks.job.progress).toBe(50)
    expect(editor.document.getState()).not.toHaveProperty('tasks')
    expect(editor.session.getState()).not.toHaveProperty('nodes')
  })
  it('uses one history entry for a multi-node move and none for unchanged commands', () => {
    const editor = fixture(),
      before = editor.read(),
      listener = vi.fn<() => void>()
    editor.document.subscribe(listener)
    editor.commands.edit('node-0', 'original')
    editor.commands.removeNodes(['missing'])
    expect(listener).not.toHaveBeenCalled()
    editor.commands.moveMany({ 'node-0': { x: 10, y: 20 }, 'node-1': { x: 610, y: 20 } })
    expect(listener).toHaveBeenCalledTimes(1)
    expect(editor.read().past).toHaveLength(before.past.length + 1)
    editor.commands.undo()
    expect(editor.read().nodes).toBe(before.nodes)
  })
  it('does not let an old input blur close a newer history group', () => {
    const editor = fixture(),
      a = Symbol('a'),
      b = Symbol('b')
    editor.commands.beginHistory(a)
    editor.commands.edit('node-0', 'first')
    editor.commands.beginHistory(b)
    editor.commands.endHistory(a)
    editor.commands.edit('node-1', 'second')
    editor.commands.edit('node-1', 'second continued')
    editor.commands.endHistory(b)
    editor.commands.undo()
    expect(editor.read().nodes[1].data.prompt).toBe('original')
    expect(editor.read().nodes[0].data.prompt).toBe('first')
  })
  it('keeps successful remote results out of history and read-only document writes', () => {
    const editor = fixture(),
      before = editor.read().past
    editor.commands.beginHistory()
    editor.images.acceptTask('node-0', task('job'))
    editor.commands.endHistory()
    expect(editor.read().past).toBe(before)
    editor.commands.setWritable(false)
    const nodes = editor.read().nodes
    editor.images.acceptTask('node-0', task('new-job'))
    expect(editor.read().nodes).toBe(nodes)
    expect(editor.images.read().tasks['new-job'].result).toBeDefined()
    editor.commands.setWritable(true)
    expect(editor.read().nodes[0].data.result?.id).toBe('new-job')
    expect(editor.read().past).toBe(before)
  })
  it('does not revive deleted nodes on acceptance and preserves results through undo', () => {
    const editor = fixture()
    editor.commands.edit('node-0', 'new prompt')
    editor.images.acceptTask('node-0', task('job'))
    editor.commands.undo()
    expect(editor.read().nodes[0].data.prompt).toBe('original')
    expect(editor.read().nodes[0].data.result?.id).toBe('job')
    editor.commands.removeNodes(['node-0'])
    editor.images.acceptTask('node-0', task('deleted-job'))
    expect(findNode(editor.read(), 'node-0')).toBeUndefined()
    expect(editor.images.read().nodeTasks['node-0']).toBe('job')
  })
  it('does not bind image tasks or apply image results to video nodes', () => {
    const editor = fixture()
    editor.commands.add('video', { x: 0, y: 0 })
    const id = editor.read().selectedId!
    const video = findNode(editor.read(), id)
    editor.images.acceptTask(id, { ...task('wrong-kind'), nodeId: id })
    expect(editor.images.read().nodeTasks[id]).toBeUndefined()
    expect(findNode(editor.read(), id)).toBe(video)
    // A stale restored binding must not contaminate a video document either.
    editor.images.state.setState({ nodeTasks: { [id]: 'wrong-kind' } })
    editor.images.receiveTasks([{ ...task('wrong-kind'), nodeId: id }])
    expect(findNode(editor.read(), id)).toBe(video)
    expect(editor.images.read().tasks['wrong-kind']).toBeDefined()
  })
  it('keeps unaffected edges stable through removal and highlight changes', () => {
    const editor = fixture()
    editor.commands.connect('node-0', 'node-2')
    editor.commands.connect('node-1', 'node-2')
    editor.commands.connect('node-0', 'node-1')
    const before = editor.read().edges,
      project = createEdgeProjection()
    const views = project(before, [], [], [])
    const active = project(before, [], [], [before[0].id])
    expect(active[0]).not.toBe(views[0])
    expect(active[1]).toBe(views[1])
    editor.commands.removeEdges([before[0].id])
    expect(editor.read().edges[0].order).toBe(0)
    expect(editor.read().edges[1]).toBe(before[2])
  })
})
