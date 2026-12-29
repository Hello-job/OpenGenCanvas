import { useRef, type RefObject } from 'react'
import { useReactFlow } from '@xyflow/react'
import type { CanvasEditor } from '@/pages/canvas/editor/editor'
import type { CanvasDocument } from '@/pages/canvas/editor/document'
import { parseClipboardGraph } from '@/pages/canvas/editor/clipboard'

import { selectedGraph } from '@/pages/canvas/editor/selection'

export function useCanvasClipboard(
  store: CanvasEditor,
  pointer: RefObject<{ x: number; y: number }>,
  root: RefObject<HTMLElement | null>,
  setNotice: (message: string) => void,
  close: () => void,
  upload: (files: File[], point: { x: number; y: number }) => void,
) {
  const flow = useReactFlow()
  const clipboard = useRef<CanvasDocument | null>(null)
  const copy = async (id: string) => {
    const state = store.read()
    const ids = state.selectedIds.includes(id) ? state.selectedIds : [id]
    const graph = selectedGraph(state, ids)
    if (!graph.nodes.length) return
    clipboard.current = structuredClone(graph)
    try {
      await navigator.clipboard.writeText(
        JSON.stringify({ format: 'opengencanvas-graph-v1', ...graph }),
      )
      setNotice('节点已复制')
    } catch {
      setNotice('已复制，可在当前画布粘贴')
    }
  }
  const pasteText = (text: string, point = pointer.current) => {
    let graph = clipboard.current
    const parsed = parseClipboardGraph(text, store.read().catalog)
    if (parsed) graph = parsed
    else if (text && text.length <= 200_000 && !text.includes('opengencanvas-'))
      graph = {
        edges: [],
        nodes: [
          {
            id: '',
            type: 'text',
            schemaVersion: 1,
            name: '文本节点',
            position: { x: 0, y: 0 },
            data: { text, prompt: '' },
          },
        ],
      }
    else if (text) {
      setNotice('无法粘贴此内容')
      return
    }
    try {
      if (graph) store.commands.pasteGraph(graph, flow.screenToFlowPosition(point))
      else setNotice('没有可粘贴的节点')
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '粘贴失败')
    }
    close()
    root.current?.focus({ preventScroll: true })
  }
  const paste = async (point = pointer.current) => {
    try {
      const items = await navigator.clipboard.read()
      const files: File[] = []
      for (const item of items) {
        const type = item.types.find((type) =>
          ['image/png', 'image/jpeg', 'image/webp'].includes(type),
        )
        if (type)
          files.push(
            new File([await item.getType(type)], `粘贴图片.${type.split('/')[1]}`, { type }),
          )
      }
      if (files.length) {
        upload(files, point)
        close()
        return
      }
    } catch {
      /* Text fallback supports browsers without ClipboardItem access. */
    }
    try {
      pasteText(await navigator.clipboard.readText(), point)
    } catch {
      pasteText('', point)
    }
  }
  return { copy, paste, pasteText }
}
