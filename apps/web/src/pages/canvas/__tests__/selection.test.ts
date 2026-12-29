import { describe, expect, it, vi } from 'vitest'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import { parseClipboardGraph } from '@/pages/canvas/editor/clipboard'
import { selectedGraph } from '@/pages/canvas/editor/selection'
import { createNodeProjection } from '@/pages/canvas/editor/flow-projection'

function fixture() {
  const editor = createCanvasEditor()
  editor.commands.add('text', { x: 0, y: 0 })
  editor.commands.add('image', { x: 500, y: 20 })
  editor.commands.add('video', { x: 1000, y: 40 })
  const [a, b, c] = editor.read().nodes
  editor.commands.connect(a.id, b.id)
  editor.commands.connect(b.id, c.id)
  editor.document.setState({ past: [], future: [] })
  return { editor, a, b, c }
}

describe('selection commands and graph clipboard', () => {
  it('keeps selection out of document/history and preserves unrelated Flow identities', () => {
    const { editor, a, b } = fixture()
    const listener = vi.fn<() => void>()
    editor.document.subscribe(listener)
    const project = createNodeProjection()
    const presentation = { selectedId: null, selectedIds: [], positions: {}, measurements: {} }
    const before = project(editor.read().nodes, presentation)
    editor.commands.selectMany([a.id, b.id, a.id, 'missing'])
    expect(editor.read().selectedIds).toEqual([a.id, b.id])
    expect(editor.read().selectedId).toBeNull()
    expect(listener).not.toHaveBeenCalled()
    const next = project(editor.read().nodes, {
      ...presentation,
      selectedIds: editor.read().selectedIds,
    })
    expect(next[2]).toBe(before[2])
    editor.commands.renameNode(a.id, '新名称')
    expect(
      project(editor.read().nodes, { ...presentation, selectedIds: editor.read().selectedIds }),
    ).toBe(next)
  })
  it('clones only internal edges, remaps IDs and keeps relative positions with one undo', () => {
    const { editor, a, b, c } = fixture()
    editor.commands.duplicateMany([a.id, b.id])
    const state = editor.read(),
      [copyA, copyB] = state.nodes.slice(3)
    expect(state.nodes[2]).toBe(c)
    expect(copyA.id).not.toBe(a.id)
    expect(copyB.position.x - copyA.position.x).toBe(b.position.x - a.position.x)
    expect(state.edges).toHaveLength(3)
    expect(state.edges[2]).toMatchObject({ source: copyA.id, target: copyB.id, order: 0 })
    expect(state.past).toHaveLength(1)
    expect(state.selectedIds).toEqual([copyA.id, copyB.id])
    editor.commands.undo()
    expect(editor.read().nodes).toHaveLength(3)
    editor.commands.redo()
    expect(editor.read().nodes.slice(3)).toEqual([copyA, copyB])
    expect(
      editor
        .snapshot()
        .nodes.slice(3)
        .map((node) => node.id),
    ).toEqual([copyA.id, copyB.id])
  })
  it.each(['grid', 'horizontal', 'vertical'] as const)(
    'arranges %s in one undo and leaves other nodes unchanged',
    (layout) => {
      const { editor, a, b, c } = fixture()
      editor.commands.selectMany([a.id, b.id])
      editor.commands.arrange([a.id, b.id], layout)
      expect(editor.read().nodes[2]).toBe(c)
      expect(editor.read().selectedIds).toEqual([a.id, b.id])
      expect(editor.read().past).toHaveLength(1)
      const positions = editor.read().nodes.map((node) => node.position)
      editor.commands.undo()
      expect(editor.read().nodes[1]).toBe(b)
      editor.commands.redo()
      expect(editor.read().nodes.map((node) => node.position)).toEqual(positions)
    },
  )
  it('deletes multiple nodes and edges in one undo; rejects read-only mutation', () => {
    const { editor, a, b } = fixture()
    editor.commands.selectMany([a.id, b.id])
    editor.commands.removeNodes([a.id, b.id])
    expect(editor.read().nodes).toHaveLength(1)
    expect(editor.read().edges).toHaveLength(0)
    expect(editor.read().selectedIds).toEqual([])
    editor.commands.undo()
    expect(editor.read().edges).toHaveLength(2)
    editor.commands.setWritable(false)
    const before = editor.read()
    editor.commands.duplicateMany([a.id, b.id])
    editor.commands.arrange([a.id, b.id], 'vertical')
    editor.commands.renameNode(a.id, 'forbidden')
    editor.commands.removeNodes([a.id, b.id])
    expect(editor.read().nodes).toBe(before.nodes)
  })
  it('sanitizes graph payloads, rejects duplicates and retains legacy clipboard support', () => {
    const { editor, a, b } = fixture()
    const graph = selectedGraph(editor.read(), [a.id, b.id])
    const payload = { format: 'opengencanvas-graph-v1', ...graph }
    expect(parseClipboardGraph(JSON.stringify(payload))?.nodes).toHaveLength(2)
    expect(parseClipboardGraph(JSON.stringify({ ...payload, nodes: [a, a] }))).toBeNull()
    expect(
      parseClipboardGraph(
        JSON.stringify({ ...payload, nodes: [{ ...a, position: { x: 'bad', y: 0 } }] }),
      ),
    ).toBeNull()
    expect(
      parseClipboardGraph(JSON.stringify({ format: 'opengencanvas-node-v1', node: a }))?.nodes,
    ).toHaveLength(1)
    expect(parseClipboardGraph('{bad')).toBeNull()
  })
  it('rejects oversized batches before any partial insertion', () => {
    const { editor, a } = fixture()
    const before = editor.read()
    expect(() =>
      editor.commands.pasteGraph({ nodes: Array(1000).fill(a), edges: [] }, { x: 0, y: 0 }),
    ).toThrow('1000')
    expect(editor.read().nodes).toBe(before.nodes)
    expect(editor.read().past).toHaveLength(0)
  })
})
