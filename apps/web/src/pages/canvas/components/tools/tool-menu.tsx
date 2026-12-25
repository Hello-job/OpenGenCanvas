import { Fragment } from 'react'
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
  const compact = placement === 'canvas'
  const tools = toolRegistry.forPlacement(placement, context)
  // Paste follows the undo group on the canvas, but stays next to copy on nodes.
  if (compact) tools.sort((a, b) => Number(a.id === 'paste') - Number(b.id === 'paste'))
  return tools.map((tool) => (
    <Fragment key={tool.id}>
      {placement === 'node' && tool.id === 'copy' && <MenuDivider />}
      {compact && (tool.id === 'undo' || tool.id === 'paste') && <MenuDivider compact />}
      <MenuItem
        compact={compact}
        disabled={!toolRegistry.available(tool, context)}
        shortcut={tool.shortcut && shortcuts[tool.shortcut]}
        onClick={() => execute(tool.id)}
      >
        {tool.label}
      </MenuItem>
    </Fragment>
  ))
}
