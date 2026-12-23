import { describe, expect, it } from 'vitest'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import { canvasDiff } from '@/pages/canvas/editor/persistence'
import { memberIds } from '@/pages/canvas/editor/groups/membership'

function fixture() {
  const editor = createCanvasEditor()
  for (const x of [0, 400, 2000, 2400, 4000, 4400]) editor.commands.add('text', { x, y: 100 })
  const [a, b, c, d, e, f] = editor.read().nodes
  editor.commands.group([a.id, b.id])
  const first = editor.read().nodes.at(-1)!
  editor.commands.group([c.id, d.id])
  const second = editor.read().nodes.at(-1)!
  editor.document.setState({ past: [], future: [] })
  return { editor, a, b, c, d, e, f, first, second }
}

describe('ordinary group drop', () => {
  it('joins on drop with coordinates and membership in one save/undo, then restores on reload', () => {
    const { editor, e, first, second } = fixture()
    const before = editor.snapshot()
    editor.commands.dropMany({ [e.id]: { x: 200, y: 100 } })
    const after = editor.snapshot()
    expect(memberIds(editor.read().nodes.find((n) => n.id === first.id)!)).toContain(e.id)
    expect(editor.read().nodes.find((n) => n.id === second.id)).toBe(second)
    expect(editor.read().past).toHaveLength(1)
    const diff = canvasDiff(before, after, { sessionId: crypto.randomUUID(), generation: 1 }, 1)!
    expect(diff.nodes.update.map((n) => n.id).sort()).toEqual([first.id, e.id].sort())
    editor.commands.undo()
    expect(editor.snapshot()).toEqual(before)
    editor.commands.redo()
    expect(editor.snapshot()).toEqual(after)
    editor.commands.load(after)
    expect(editor.snapshot()).toEqual(after)
  })

  it('moves between groups atomically and releases members dropped outside', () => {
    const { editor, a, first, second } = fixture()
    editor.commands.dropMany({ [a.id]: { x: 2100, y: 100 } })
    expect(memberIds(editor.read().nodes.find((n) => n.id === first.id)!)).not.toContain(a.id)
    expect(memberIds(editor.read().nodes.find((n) => n.id === second.id)!)).toContain(a.id)
    const grouped = editor.snapshot()
    editor.commands.dropMany({ [a.id]: { x: 3000, y: 1000 } })
    expect(editor.read().nodes.flatMap(memberIds)).not.toContain(a.id)
    editor.commands.undo()
    expect(editor.snapshot()).toEqual(grouped)
  })

  it('handles multi-selection and uses measured size for the center hit test', () => {
    const { editor, e, f, first } = fixture()
    editor.commands.dropMany(
      { [e.id]: { x: 700, y: 100 }, [f.id]: { x: 200, y: 100 } },
      { [e.id]: { width: 100, height: 100 } },
    )
    expect(memberIds(editor.read().nodes.find((n) => n.id === first.id)!)).toContain(e.id)
    expect(memberIds(editor.read().nodes.find((n) => n.id === first.id)!)).toContain(f.id)
    expect(editor.read().past).toHaveLength(1)
  })

  it('does not nest containers, claim stationary nodes or detach carried members', () => {
    const { editor, a, b, c, first, second } = fixture()
    editor.commands.dropMany({
      [first.id]: { x: first.position.x + 2000, y: first.position.y },
      [a.id]: { x: a.position.x + 2000, y: a.position.y },
    })
    expect(memberIds(editor.read().nodes.find((n) => n.id === first.id)!)).toEqual([a.id, b.id])
    expect(memberIds(editor.read().nodes.find((n) => n.id === second.id)!)).toContain(c.id)
    expect(memberIds(editor.read().nodes.find((n) => n.id === second.id)!)).not.toContain(first.id)
    expect(editor.read().nodes.find((n) => n.id === b.id)!.position.x).toBe(b.position.x + 2000)
  })

  it('keeps grid slots fixed and excludes storyboard destinations', () => {
    const { editor, e, first } = fixture()
    editor.commands.add('image', { x: 1000, y: 1000 })
    const a = editor.read().nodes.at(-1)!
    editor.commands.add('image', { x: 1600, y: 1000 })
    const b = editor.read().nodes.at(-1)!
    editor.commands.group([a.id, b.id], 'grid')
    const board = editor.read().nodes.at(-1)!
    const cell = editor.read().nodes.find((n) => n.id === a.id)!
    editor.commands.dropMany({ [a.id]: { x: 200, y: 100 }, [e.id]: board.position })
    expect(editor.read().nodes.find((n) => n.id === a.id)).toBe(cell)
    expect(editor.read().nodes.find((n) => n.id === board.id)).toBe(board)
    expect(memberIds(editor.read().nodes.find((n) => n.id === first.id)!)).not.toContain(a.id)
    expect(editor.read().nodes.flatMap(memberIds)).not.toContain(e.id)
  })

  it('does not change membership for layout, unchanged drops or read-only documents', () => {
    const { editor, e } = fixture()
    editor.commands.moveMany({ [e.id]: { x: 200, y: 100 } })
    const before = editor.snapshot()
    editor.commands.dropMany({ [e.id]: { x: 200, y: 100 } })
    expect(editor.snapshot()).toEqual(before)
    editor.commands.setWritable(false)
    editor.commands.dropMany({ [e.id]: { x: 300, y: 100 } })
    expect(editor.snapshot()).toEqual(before)
    expect(editor.read().nodes.flatMap(memberIds)).not.toContain(e.id)
  })
})
