import { describe, expect, it } from 'vitest'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import { createNodeProjection } from '@/pages/canvas/editor/flow-projection'
import { canvasDiff, copyCanvasSnapshot } from '@/pages/canvas/editor/persistence'
import { selectedGraph } from '@/pages/canvas/editor/selection'
import { parseClipboardGraph } from '@/pages/canvas/editor/clipboard'
import { memberIds } from '@/pages/canvas/editor/groups/membership'

function fixture() {
  const editor = createCanvasEditor()
  editor.commands.add('image', { x: 0, y: 0 })
  editor.commands.add('image', { x: 600, y: 0 })
  editor.commands.add('text', { x: 1500, y: 0 })
  const [a, b, c] = editor.read().nodes
  editor.commands.connect(a.id, b.id)
  editor.document.setState({ past: [], future: [] })
  return { editor, a, b, c }
}
describe('group and storyboard document boundaries', () => {
  it('only creates groups through selection tools and records grid creation as one undo', () => {
    const { editor, a, b, c } = fixture()
    const before = editor.snapshot()
    expect(() => editor.commands.add('group', { x: 0, y: 0 })).toThrow('分组工具')
    expect(() => editor.commands.add('storyboard', { x: 0, y: 0 })).toThrow('分组工具')
    expect(() => editor.commands.group([a.id, c.id], 'grid')).toThrow('图片节点')
    expect(editor.snapshot()).toEqual(before)
    editor.commands.group([a.id, b.id], 'grid')
    const grouped = editor.snapshot()
    expect(editor.read().past).toHaveLength(1)
    expect(memberIds(editor.read().nodes.at(-1)!)).toEqual([a.id, b.id])
    expect(editor.read().nodes[2]).toBe(c)
    editor.commands.undo()
    expect(editor.snapshot()).toEqual(before)
    editor.commands.redo()
    expect(editor.snapshot()).toEqual(grouped)
    editor.commands.load(grouped)
    expect(editor.snapshot()).toEqual(grouped)
  })
  it('groups and moves members once, keeps unrelated identities, dissolves without deleting contents', () => {
    const { editor, a, b, c } = fixture()
    editor.commands.group([a.id, b.id])
    const group = editor.read().nodes.at(-1)!
    expect(group.type).toBe('group')
    expect(editor.read().past).toHaveLength(1)
    expect(editor.read().nodes[2]).toBe(c)
    const before = editor.snapshot()
    editor.commands.moveMany({
      [group.id]: { x: group.position.x + 100, y: group.position.y + 50 },
    })
    expect(editor.read().nodes[0].position).toEqual({ x: 100, y: 50 })
    expect(editor.read().nodes[1].position).toEqual({ x: 700, y: 50 })
    expect(editor.read().past).toHaveLength(2)
    editor.commands.undo()
    expect(editor.snapshot()).toEqual(before)
    editor.commands.ungroup(group.id)
    expect(editor.read().nodes).toHaveLength(3)
    expect(editor.read().edges).toHaveLength(1)
    editor.commands.undo()
    expect(editor.read().nodes).toHaveLength(4)
    editor.commands.removeNodes([group.id])
    expect(editor.read().nodes).toEqual([c])
    expect(editor.read().edges).toHaveLength(0)
    editor.commands.undo()
    expect(memberIds(editor.read().nodes.at(-1)!)).toEqual([a.id, b.id])
  })
  it('converts groups through create/delete batches; remaps copied members and preserves source task-free IDs', () => {
    const { editor, a, b } = fixture()
    editor.commands.group([a.id, b.id])
    const group = editor.read().nodes.at(-1)!,
      before = editor.snapshot()
    editor.commands.convertGroup(group.id)
    const board = editor.read().nodes.at(-1)!
    expect(board.type).toBe('storyboard')
    expect(
      Object.keys(editor.snapshot().nodes.find((n) => n.id === board.id)!.size).sort(),
    ).toEqual(['height', 'width'])
    expect(board.data.storyboard?.slots).toEqual([a.id, b.id, null, null])
    const diff = canvasDiff(
      before,
      editor.snapshot(),
      { sessionId: crypto.randomUUID(), generation: 1 },
      1,
    )!
    expect(diff.nodes.delete).toEqual([group.id])
    expect(diff.nodes.create[0].type).toBe('storyboard')
    const graph = selectedGraph(editor.read(), [board.id])
    expect(graph.nodes).toHaveLength(3)
    const parsed = parseClipboardGraph(
      JSON.stringify({ format: 'opengencanvas-graph-v1', ...graph }),
    )!
    editor.commands.pasteGraph(parsed, { x: 2000, y: 0 })
    const copy = editor.read().nodes.at(-1)!
    expect(copy.type).toBe('storyboard')
    expect(memberIds(copy)).toHaveLength(2)
    expect(memberIds(copy).some((id) => [a.id, b.id].includes(id))).toBe(false)
    expect(editor.read().edges).toHaveLength(2)
    const copied = copyCanvasSnapshot(editor.snapshot())
    const ids = new Set(copied.nodes.map((n) => n.id))
    for (const n of copied.nodes)
      for (const id of (n.data.storyboard?.slots ?? []).filter(Boolean))
        expect(ids.has(id!)).toBe(true)
  })
  it('swaps, detaches overflow, clears and restores each operation with one undo', () => {
    const { editor, a, b, c } = fixture()
    editor.commands.group([a.id, b.id])
    editor.commands.convertGroup(editor.read().nodes.at(-1)!.id)
    const id = editor.read().selectedId!
    editor.commands.swapStorySlots(id, 0, 3)
    const before = editor.snapshot()
    editor.commands.storyboardLayout(id, { rows: 1, columns: 1 })
    expect(memberIds(editor.read().nodes.find((n) => n.id === id)!)).toEqual([])
    expect(editor.read().nodes.find((n) => n.id === a.id)!.position.x).toBeGreaterThan(280)
    expect(editor.read().nodes.find((n) => n.id === c.id)).toBe(c)
    editor.commands.undo()
    expect(editor.snapshot()).toEqual(before)
    editor.commands.clearStorySlots(id)
    expect(editor.read().nodes).toHaveLength(2)
    expect(editor.read().edges).toHaveLength(0)
    editor.commands.undo()
    expect(editor.snapshot()).toEqual(before)
    editor.commands.detachStorySlot(id, 3, { x: 1000, y: 900 })
    expect(editor.read().nodes.find((n) => n.id === a.id)!.position).toEqual({ x: 1000, y: 900 })
    expect(memberIds(editor.read().nodes.find((n) => n.id === id)!)).not.toContain(a.id)
    editor.commands.undo()
    expect(editor.snapshot()).toEqual(before)
  })
  it('restores grouping and cell projection after serialized reload; content edits retain Flow identities', () => {
    const { editor, a, b } = fixture()
    editor.commands.group([a.id, b.id])
    editor.commands.convertGroup(editor.read().selectedId!)
    const saved = editor.snapshot()
    editor.commands.load(saved)
    const project = createNodeProjection(),
      presentation = { selectedId: null, positions: {}, measurements: {} }
    const before = project(editor.read().nodes, presentation),
      cell = before.find((n) => n.id === a.id)!
    expect(cell.data.groupId).toBe(editor.read().nodes.at(-1)!.id)
    expect(cell.draggable).toBe(false)
    expect(cell.width).toBe(280)
    const position = editor.read().nodes.find((n) => n.id === a.id)!.position
    editor.commands.move(a.id, { x: 900, y: 900 })
    expect(editor.read().nodes.find((n) => n.id === a.id)!.position).toEqual(position)
    editor.commands.edit(a.id, 'changed')
    expect(project(editor.read().nodes, presentation)).toBe(before)
    editor.commands.ungroup(cell.data.groupId!)
    expect(
      project(editor.read().nodes, presentation).find((n) => n.id === a.id)?.data.groupId,
    ).toBeUndefined()
  })
  it('rejects nested/duplicate groups and read-only mutations', () => {
    const { editor, a, b, c } = fixture()
    editor.commands.group([a.id, b.id])
    const group = editor.read().selectedId!
    expect(() => editor.commands.group([group, c.id])).toThrow('请选择至少两个未分组节点')
    expect(() => editor.commands.group([a.id, c.id])).toThrow('请选择至少两个未分组节点')
    editor.commands.setWritable(false)
    const before = editor.read().nodes
    editor.commands.convertGroup(group)
    editor.commands.ungroup(group)
    editor.commands.clearStorySlots(group)
    expect(editor.read().nodes).toBe(before)
  })
})
