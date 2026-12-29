import { useEffect, useRef } from 'react'
import { useNodesInitialized } from '@xyflow/react'
import { useStore } from 'zustand'
import type { ImageShortcut } from '@opengencanvas/client/lib/tool-catalog'
import { useCanvasEditor, useCanvasNodeWritable } from '@/pages/canvas/components/context'
import { useToolWorkspace } from '@/pages/canvas/components/tools/workspace-context'
import { useNavigate } from '@tanstack/react-router'

export function ImageShortcutEntry({
  tool,
  nodeId,
  preview,
}: {
  tool: ImageShortcut['id']
  nodeId: string
  preview?: boolean
}) {
  const editor = useCanvasEditor()
  const ready = useNodesInitialized()
  const writable = useStore(editor.session, (s) => s.writable)
  const lockedForEditing = useCanvasNodeWritable(nodeId)
  const open = useToolWorkspace()
  const navigate = useNavigate()
  const consumed = useRef(false)
  useEffect(() => {
    if (!ready || !writable || consumed.current) return
    const node = editor.read().nodes.find((n) => n.id === nodeId)
    if (node?.type !== 'image' || !node.data.result) return
    if (editor.read().selectedId !== nodeId) editor.commands.select(nodeId)
    if (!lockedForEditing) return
    consumed.current = true
    // Consume the launch instruction before opening the tool. A later refresh restores the saved canvas.
    void navigate({
      to: '.',
      search: (prev) => ({ ...prev, edit: undefined, viewResult: undefined }),
      replace: true,
    }).then(() => {
      if (preview) {
        if (tool === 'panorama' || node.data.layerComposition) open('image.' + tool, nodeId)
      } else if (tool === 'panorama') open('image.sheets', nodeId, { preset: 'spherical_panorama' })
      else if (tool === 'cutout') open('image.cutout', nodeId, { confirmCutout: true })
      else open('image.' + tool, nodeId)
    })
  }, [editor, ready, writable, nodeId, tool, preview, open, lockedForEditing, navigate])
  return null
}
