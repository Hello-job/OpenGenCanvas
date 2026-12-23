import { describe, expect, it, vi } from 'vitest'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import { canConnect, connectionSources } from '@/pages/canvas/editor/document'
import { canvasDiff } from '@/pages/canvas/editor/persistence'

function fixture() {
  const editor = createCanvasEditor()
  editor.commands.add('image', { x: 0, y: 0 })
  editor.commands.add('image', { x: 0, y: 400 })
  editor.commands.add('image', { x: 1200, y: 0 })
  const [a, b, target] = editor.read().nodes
  editor.commands.group([a.id, b.id])
  const group = editor.read().nodes.at(-1)!
  editor.document.setState({ past: [], future: [] })
  return { editor, a, b, target, group }
}

describe('group output connections', () => {
  it('publishes all member edges together, persists real endpoints and undoes in one step', () => {
    const { editor, a, b, target, group } = fixture()
    const before = editor.snapshot()
    const published: number[] = []
    const stop = editor.document.subscribe((state) => published.push(state.edges.length))
    editor.commands.connect(group.id, target.id)
    stop()
    expect(published).toEqual([2])
    expect(editor.read().edges).toMatchObject([
      { source: a.id, target: target.id, order: 0 },
      { source: b.id, target: target.id, order: 1 },
    ])
    const after = editor.snapshot()
    const diff = canvasDiff(before, after, { sessionId: crypto.randomUUID(), generation: 1 }, 1)!
    expect(diff.edges.create.map((edge) => edge.source)).toEqual([a.id, b.id])
    expect(diff.nodes.create).toEqual([])
    expect(editor.read().past).toHaveLength(1)
    editor.commands.undo()
    expect(editor.snapshot()).toEqual(before)
    editor.commands.redo()
    expect(editor.snapshot()).toEqual(after)
    editor.commands.load(after)
    expect(editor.snapshot()).toEqual(after)
  })

  it('keeps existing edges and appends only missing members in group order', () => {
    const { editor, a, b, target, group } = fixture()
    editor.commands.connect(a.id, target.id)
    const existing = editor.read().edges[0]
    editor.commands.connect(group.id, target.id)
    expect(editor.read().edges).toMatchObject([
      existing,
      { source: b.id, target: target.id, order: 1 },
    ])
    const history = editor.read().past.length
    expect(canConnect(editor.read(), group.id, target.id)).toBe(false)
    editor.commands.connect(group.id, target.id)
    expect(editor.read().past).toHaveLength(history)
  })

  it('rejects self references, cycles and single-input targets without partial edges', () => {
    const { editor, a, b, target, group } = fixture()
    editor.commands.connect(target.id, b.id)
    const before = editor.snapshot()
    expect(canConnect(editor.read(), group.id, a.id)).toBe(false)
    expect(canConnect(editor.read(), group.id, target.id)).toBe(false)
    editor.commands.connect(group.id, target.id)
    expect(editor.snapshot()).toEqual(before)
    editor.commands.add('director', { x: 2000, y: 0 })
    const director = editor.read().selectedId!
    expect(canConnect(editor.read(), group.id, director)).toBe(false)
    editor.commands.connect(group.id, director)
    expect(editor.read().edges).toEqual(
      before.edges.map((edge) => ({
        id: edge.id,
        source: edge.source,
        target: edge.target,
        order: edge.order,
      })),
    )
  })

  it('creates a linked target atomically and does not create an incompatible orphan', () => {
    const { editor, a, b, group } = fixture()
    const before = editor.snapshot()
    expect(() => editor.commands.add('audio', { x: 1500, y: 100 }, group.id)).toThrow('全部连接')
    expect(editor.snapshot()).toEqual(before)
    editor.commands.add('video', { x: 1500, y: 100 }, group.id, undefined, 'left-center')
    const target = editor.read().selectedId!
    expect(editor.read().edges.map((edge) => [edge.source, edge.target])).toEqual([
      [a.id, target],
      [b.id, target],
    ])
    expect(editor.read().past).toHaveLength(1)
    editor.commands.undo()
    expect(editor.snapshot()).toEqual(before)
  })

  it('ignores deleted or non-output members and respects read-only access', () => {
    const { editor, a, b, target, group } = fixture()
    editor.commands.removeNodes([b.id])
    expect(connectionSources(editor.read(), group.id).map((node) => node.id)).toEqual([a.id])
    editor.session.setState({ writable: false })
    const before = editor.snapshot()
    editor.commands.connect(group.id, target.id)
    expect(editor.snapshot()).toEqual(before)
  })

  it('waits for all affected collaboration locks and keeps failures atomic', async () => {
    const { editor, a, b, target, group } = fixture()
    editor.session.setState({
      collaboration: true,
      collaborationReady: true,
      collaborationSession: 'page',
      knownNodeIds: editor.read().nodes.map((node) => node.id),
      locks: [],
    })
    const acquire = vi.fn<(ids: string[]) => Promise<void>>(async () => {
      throw new Error('节点由其他成员编辑')
    })
    editor.setCollaborationGate(acquire)
    const before = editor.snapshot()
    editor.commands.connect(group.id, target.id)
    await vi.waitFor(() => expect(editor.read().collaborationError).toBe('节点由其他成员编辑'))
    expect(new Set(acquire.mock.calls[0][0])).toEqual(new Set([a.id, target.id, b.id]))
    expect(editor.snapshot()).toEqual(before)
    expect(editor.read().past).toHaveLength(0)
  })
})
