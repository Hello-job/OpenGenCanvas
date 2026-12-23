import { builtinModels } from '@tests/fixtures/models'
import { describe, expect, it } from 'vitest'
import { canConnect, type CanvasDocument } from '@/pages/canvas/editor/document'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'

describe('canvas boundaries', () => {
  it('rejects cycles, duplicates, invalid endpoints and text destinations', () => {
    const nodes: CanvasDocument['nodes'] = ['a', 'b', 'c', 'text'].map((id) => ({
      id,
      type: id === 'text' ? 'text' : 'image',
      schemaVersion: 1,
      name: id,
      position: { x: 0, y: 0 },
      data: { text: '', prompt: '' },
    }))
    const document: CanvasDocument = {
      nodes,
      edges: [
        { id: '1', source: 'a', target: 'b', order: 0 },
        { id: '2', source: 'b', target: 'c', order: 0 },
      ],
    }
    expect(canConnect(document, 'c', 'a')).toBe(false)
    expect(canConnect(document, 'a', 'b')).toBe(false)
    expect(canConnect(document, 'a', 'text')).toBe(false)
    expect(canConnect(document, 'missing', 'b')).toBe(false)
    expect(canConnect(document, 'b', 'b')).toBe(false)
    expect(canConnect(document, 'text', 'a')).toBe(true)
  })
  it('deleting a node also removes its incident edges without affecting another editor', () => {
    const a = createCanvasEditor(builtinModels),
      b = createCanvasEditor(builtinModels)
    a.commands.add('text', { x: 0, y: 0 })
    const source = a.read().nodes[0].id
    a.commands.add('image', { x: 400, y: 0 }, source)
    expect(a.read().edges).toHaveLength(1)
    a.commands.removeNodes([source])
    expect(a.read().nodes).toHaveLength(1)
    expect(a.read().edges).toHaveLength(0)
    expect(b.read().nodes).toHaveLength(0)
  })
})

describe('canvas command history', () => {
  it('creates an upstream reference in one undo step and respects read-only state', () => {
    const store = createCanvasEditor(builtinModels)
    store.commands.add('image', { x: 600, y: 0 })
    const target = store.read().nodes[0].id
    store.commands.add('text', { x: 0, y: 0 }, undefined, target)
    expect(store.read().edges[0]).toMatchObject({
      source: store.read().selectedId,
      target,
      order: 0,
    })
    store.commands.undo()
    expect(store.read().nodes).toHaveLength(1)
    expect(store.read().edges).toHaveLength(0)
    store.commands.redo()
    expect(store.read().nodes).toHaveLength(2)
    expect(store.read().edges).toHaveLength(1)
    store.commands.setWritable(false)
    store.commands.add('image', { x: 0, y: 500 }, undefined, target)
    expect(store.read().nodes).toHaveLength(2)
    expect(store.read().edges).toHaveLength(1)
  })
  it('undoes create-and-connect as one operation and restores both on redo', () => {
    const store = createCanvasEditor(builtinModels)
    store.commands.add('text', { x: 0, y: 0 })
    const source = store.read().nodes[0].id
    store.commands.add('image', { x: 600, y: 0 }, source)
    store.commands.undo()
    expect(store.read().nodes).toHaveLength(1)
    expect(store.read().edges).toHaveLength(0)
    store.commands.redo()
    expect(store.read().nodes).toHaveLength(2)
    expect(store.read().edges).toHaveLength(1)
  })
  it('groups a drag into one undo and restores deleted incident edges', () => {
    const store = createCanvasEditor(builtinModels)
    store.commands.add('image', { x: 0, y: 0 })
    const id = store.read().nodes[0].id
    store.commands.add('video', { x: 600, y: 0 }, id)
    store.commands.beginHistory()
    store.commands.move(id, { x: 10, y: 20 })
    store.commands.move(id, { x: 40, y: 50 })
    store.commands.endHistory()
    store.commands.undo()
    expect(store.read().nodes[0].position).toEqual({ x: 0, y: 0 })
    store.commands.removeNodes([id])
    expect(store.read().edges).toHaveLength(0)
    store.commands.undo()
    expect(store.read().edges).toHaveLength(1)
    expect(store.read().nodes).toHaveLength(2)
  })
  it('duplicates editable data without sharing references or copying incident edges', () => {
    const store = createCanvasEditor(builtinModels)
    store.commands.add('image', { x: 0, y: 0 })
    const id = store.read().nodes[0].id
    store.commands.edit(id, 'original')
    store.commands.duplicate(id)
    const copy = store.read().selectedId!
    expect(copy).not.toBe(id)
    store.commands.edit(copy, 'changed')
    expect(store.read().nodes[0].data.prompt).toBe('original')
    expect(store.read().edges).toHaveLength(0)
    store.commands.undo()
    store.commands.add('text', { x: 0, y: 500 })
    expect(store.read().future).toHaveLength(0)
  })
})
