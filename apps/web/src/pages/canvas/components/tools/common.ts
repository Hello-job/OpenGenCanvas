import type { ToolContext, ToolDefinition } from '@/pages/canvas/editor/tool-registry'

const targets = ({ editor, nodeId }: ToolContext) => {
  const { selectedIds } = editor.read()
  return nodeId && selectedIds.includes(nodeId) ? selectedIds : nodeId ? [nodeId] : []
}

export const commonTools: readonly ToolDefinition[] = [
  {
    id: 'copy',
    label: '复制节点',
    placements: ['node'],
    mutates: false,
    shortcut: 'copy',
    disabled: ({ nodeId }) => !nodeId,
    run: ({ nodeId, copy }) => copy(nodeId!),
  },
  {
    id: 'duplicate',
    label: '创建副本',
    placements: ['node'],
    mutates: true,
    shortcut: 'duplicate',
    disabled: ({ nodeId }) => !nodeId,
    run: (context) => context.editor.commands.duplicateMany(targets(context)),
  },
  {
    id: 'paste',
    label: '粘贴',
    placements: ['node', 'canvas'],
    mutates: true,
    shortcut: 'paste',
    run: ({ paste, point }) => paste(point),
  },
  {
    id: 'delete',
    label: '删除',
    placements: ['node'],
    mutates: true,
    shortcut: 'delete',
    disabled: ({ nodeId }) => !nodeId,
    run: (context) => context.editor.commands.removeNodes(targets(context)),
  },
  {
    id: 'delete-edge',
    label: '删除连线',
    placements: ['edge'],
    mutates: true,
    disabled: ({ edgeId }) => !edgeId,
    run: ({ editor, edgeId }) => editor.commands.removeEdges([edgeId!]),
  },
  {
    id: 'undo',
    label: '撤销',
    placements: ['canvas', 'toolbar'],
    mutates: true,
    shortcut: 'undo',
    disabled: ({ editor }) => !editor.read().past.length,
    run: ({ editor }) => editor.commands.undo(),
  },
  {
    id: 'redo',
    label: '重做',
    placements: ['canvas', 'toolbar'],
    mutates: true,
    shortcut: 'redo',
    disabled: ({ editor }) => !editor.read().future.length,
    run: ({ editor }) => editor.commands.redo(),
  },
]
