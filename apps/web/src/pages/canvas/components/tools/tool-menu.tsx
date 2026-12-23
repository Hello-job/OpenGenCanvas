import { useCanvasEditor } from '@/pages/canvas/components/context'
import { useStore } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import type { ToolContext, ToolDefinition } from '@/pages/canvas/editor/tool-registry'
import { findNode } from '@/pages/canvas/editor/selectors'
import { MenuItem, MenuDivider } from '@/pages/canvas/components/context-menu'
import { toolRegistry } from './builtins'

export function ToolMenu({
  placement,
  context,
  mod,
  execute,
}: {
  placement: 'canvas' | 'node' | 'edge'
  context: ToolContext
  mod: string
  execute: (id: string) => void
}) {
  const editor = useCanvasEditor()
  useStore(editor.session, (s) => s.writable)
  useStore(
    editor.document,
    useShallow((s) => [
      context.nodeId ? findNode(s, context.nodeId) : undefined,
      s.past.length > 0,
      s.future.length > 0,
    ]),
  )
  const shortcuts: Record<NonNullable<ToolDefinition['shortcut']>, string> = {
    copy: `${mod}C`,
    paste: `${mod}V`,
    duplicate: `${mod}D`,
    delete: `${mod}⌫`,
    undo: `${mod}Z`,
    redo: `⇧${mod}Z`,
  }
  return toolRegistry.forPlacement(placement, context).map((tool) => (
    <span key={tool.id} className="contents">
      {((placement === 'node' && tool.id === 'copy') ||
        (placement === 'canvas' && tool.id === 'undo')) && <MenuDivider />}
      <MenuItem
        disabled={!toolRegistry.available(tool, context)}
        shortcut={tool.shortcut && shortcuts[tool.shortcut]}
        onClick={() => execute(tool.id)}
      >
        {tool.label}
      </MenuItem>
    </span>
  ))
}
