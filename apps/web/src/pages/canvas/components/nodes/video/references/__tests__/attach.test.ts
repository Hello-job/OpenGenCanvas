import { videoReferences as t } from '@/i18n/messages/video-references'
import { expect, it } from 'vitest'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import { attachReference, referenceCapacity } from '../attach'

function setup() {
  const editor = createCanvasEditor([
    {
      id: 'video',
      name: 'Test',
      kind: 'video',
      fields: [],
      canGenerate: true,
      revision: '1',
      maxImages: 2,
    },
  ])
  const id = editor.commands.add('video', { x: 400, y: 0 })!
  const input: CanvasNode = {
    id: crypto.randomUUID(),
    type: 'image',
    schemaVersion: 1,
    name: 'A',
    position: { x: 0, y: 0 },
    data: {
      text: '',
      prompt: '',
      result: {
        id: 'image',
        url: '/image',
        width: 360,
        height: 640,
        byteSize: 1024,
        createdAt: '',
        contentType: 'image/png',
      },
    },
  }
  return { editor, id, input }
}
it('keeps the video selected and undoes the new source and edge together', () => {
  const { editor, id, input } = setup()
  const output = editor.read().nodes[0]
  attachReference(editor, id, input)
  const state = editor.read()
  expect(state.nodes.find((n) => n.id === id)).toEqual(output)
  expect(state.selectedId).toBe(id)
  expect(state.edges).toMatchObject([{ source: input.id, target: id }])
  expect(state.nodes.find((n) => n.id === input.id)?.position.x).toBeLessThan(output.position.x)
  editor.commands.undo()
  expect(editor.read().nodes).toEqual([output])
  expect(editor.read().edges).toEqual([])
})
it('rejects unsupported media and duplicate references without leaving a source node', () => {
  const { editor, id, input } = setup()
  expect(() => referenceCapacity(editor, id, 'audio')).toThrow(t.blocked)
  expect(() => referenceCapacity(editor, id, 'video')).toThrow(t.blocked)
  attachReference(editor, id, input)
  expect(() => attachReference(editor, id, { ...input, id: crypto.randomUUID() })).toThrow(
    '此素材已引用',
  )
  expect(editor.read().nodes).toHaveLength(2)
})
it('checks write access again after upload', () => {
  const { editor, id, input } = setup()
  referenceCapacity(editor, id, 'image')
  editor.commands.setWritable(false)
  expect(() => attachReference(editor, id, input)).toThrow(t.unavailable)
  expect(editor.read().nodes).toHaveLength(1)
})
