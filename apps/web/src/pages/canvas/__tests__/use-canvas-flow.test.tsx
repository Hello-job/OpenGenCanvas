// @vitest-environment jsdom
import { act, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import { useCanvasFlow } from '@/pages/canvas/hooks/use-canvas-flow'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'

async function setup() {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const editor = createCanvasEditor()
  editor.commands.add('image', { x: 0, y: 0 })
  editor.commands.add('image', { x: 600, y: 0 })
  editor.commands.group(editor.read().nodes.map((node) => node.id))
  const group = editor.read().nodes.at(-1)!
  editor.document.setState({ past: [], future: [] })
  let flow!: ReturnType<typeof useCanvasFlow>
  function Probe() {
    const value = useCanvasFlow(editor)
    useEffect(() => {
      flow = value
    }, [value])
    return null
  }
  const root = createRoot(document.createElement('div'))
  await act(async () => root.render(<Probe />))
  return {
    editor,
    group,
    get flow() {
      return flow
    },
    close: () => act(async () => root.unmount()),
  }
}

it('previews successive frame resizes before release without moving members or saving drafts', async () => {
  const view = await setup()
  const { editor, group } = view
  const before = editor.snapshot()
  const members = view.flow.nodes.filter((node) => node.id !== group.id)
  const position = { x: group.position.x - 100, y: group.position.y - 80 }
  const size = { width: group.size!.width + 100, height: group.size!.height + 80 }
  try {
    for (const delta of [40, 0]) {
      const dimensions = { width: size.width - delta, height: size.height - delta }
      await act(async () =>
        view.flow.onNodesChange([
          { id: group.id, type: 'position', position },
          { id: group.id, type: 'dimensions', resizing: true, dimensions, setAttributes: true },
        ]),
      )
      const frame = view.flow.nodes.find((node) => node.id === group.id)!
      expect(frame.position).toEqual(position)
      expect(frame.style).toEqual(dimensions)
      expect(view.flow.nodes.filter((node) => node.id !== group.id)).toEqual(members)
      expect(editor.snapshot()).toEqual(before)
      expect(editor.read().past).toHaveLength(0)
    }
    await act(async () => {
      editor.commands.resizeGroup(group.id, position, size)
      view.flow.onNodesChange([
        { id: group.id, type: 'dimensions', resizing: false, dimensions: size },
      ])
    })
    expect(editor.read().past).toHaveLength(1)
    expect(editor.snapshot().nodes.find((node) => node.id === group.id)).toMatchObject({
      position,
      size,
    })
    await act(async () => editor.commands.undo())
    expect(editor.snapshot()).toEqual(before)
    expect(view.flow.nodes.find((node) => node.id === group.id)!.style).toEqual(group.size)
    await act(async () => editor.commands.redo())
    expect(view.flow.nodes.find((node) => node.id === group.id)!.style).toEqual(size)
  } finally {
    await view.close()
  }
})

it('drops a resize preview when editing becomes read-only and ignores further resize changes', async () => {
  const view = await setup()
  const { editor, group } = view
  const before = editor.snapshot()
  const dimensions = { width: group.size!.width + 150, height: group.size!.height + 90 }
  try {
    await act(async () =>
      view.flow.onNodesChange([{ id: group.id, type: 'dimensions', resizing: true, dimensions }]),
    )
    expect(view.flow.nodes.find((node) => node.id === group.id)!.style).toEqual(dimensions)
    await act(async () => editor.commands.setWritable(false))
    await act(async () => {
      view.flow.onNodesChange([{ id: group.id, type: 'dimensions', resizing: true, dimensions }])
      editor.commands.resizeGroup(group.id, group.position, dimensions)
    })
    expect(view.flow.nodes.find((node) => node.id === group.id)!.style).toEqual(group.size)
    expect(editor.snapshot()).toEqual(before)
    expect(editor.read().past).toHaveLength(0)
  } finally {
    await view.close()
  }
})
