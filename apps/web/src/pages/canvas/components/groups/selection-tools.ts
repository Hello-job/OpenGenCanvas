import type { ToolDefinition } from '@/pages/canvas/editor/tool-registry'
import { canGroupSelection } from '@/pages/canvas/editor/groups/membership'

export const selectionGroupTools: readonly ToolDefinition[] = [false, true].map((grid) => ({
  id: grid ? 'selection.grid-group' : 'selection.group',
  label: grid ? '创建分镜组' : '创建分组',
  placements: ['selection'],
  mutates: true,
  disabled: ({ editor }) => {
    const state = editor.read()
    return !canGroupSelection(state.nodes, state.selectedIds, grid)
  },
  run: ({ editor }) => editor.commands.group(editor.read().selectedIds, grid ? 'grid' : 'free'),
}))
