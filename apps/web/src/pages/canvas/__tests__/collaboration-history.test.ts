import { expect, it, vi } from 'vitest'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import { serializeCanvas } from '@/pages/canvas/editor/persistence'

function setup() {
  const editor = createCanvasEditor()
  editor.commands.add('text', { x: 0, y: 0 })
  const id = editor.read().nodes[0].id
  const lock = {
    nodeId: id,
    userId: 'user',
    sessionId: 'page',
    sessionGeneration: 1,
    generation: 1,
    expiresAt: new Date(Date.now() + 45000).toISOString(),
    name: 'member',
  }
  editor.session.setState({
    collaboration: true,
    collaborationReady: true,
    collaborationSession: 'page',
    knownNodeIds: [id],
    locks: [lock],
  })
  editor.commands.removeNodes([id])
  editor.session.setState({ knownNodeIds: [], locks: [] })
  return { editor, id, lock }
}

it('restores a committed deletion when a lock refresh rebuilds an identical graph', async () => {
  const { editor, id, lock } = setup()
  const acquire = vi.fn<(ids: string[], restore?: boolean) => Promise<void>>(async () => {
    const value = serializeCanvas(editor.read())
    editor.commands.receiveRemote(value, value, value, new Set())
    editor.session.setState({ locks: [{ ...lock, generation: 2 }] })
  })
  editor.setCollaborationGate(acquire)
  editor.commands.undo()
  await vi.waitFor(() => {
    expect(editor.read().collaborationError).toBe('')
    expect(editor.read().nodes.map((n) => n.id)).toContain(id)
  })
  expect(acquire).toHaveBeenCalledWith([id], true)
  expect(editor.read().collaborationError).toBe('')
})

it('keeps a new local change when it arrives while an undo is acquiring locks', async () => {
  const { editor } = setup()
  editor.setCollaborationGate(async () => {
    editor.commands.add('text', { x: 600, y: 0 })
  })
  editor.commands.undo()
  await vi.waitFor(() => expect(editor.read().collaborationError).toContain('画布已变化'))
  expect(editor.read().nodes).toHaveLength(1)
  expect(editor.read().nodes[0].position.x).toBe(600)
})
