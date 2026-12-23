import type { ToolDefinition } from '@/pages/canvas/editor/tool-registry'

export const groupTools: readonly ToolDefinition[] = [
  {
    id: 'group.storyboard',
    label: '转为分镜组',
    placements: ['node'],
    nodeTypes: ['group'],
    mutates: true,
    disabled: ({ editor, nodeId }) => {
      const state = editor.read(),
        group = state.nodes.find((node) => node.id === nodeId)
      const ids = group?.data.group?.members ?? []
      return (
        !ids.length ||
        ids.length > 25 ||
        ids.some((id) => state.nodes.find((node) => node.id === id)?.type !== 'image')
      )
    },
    run: ({ editor, nodeId }) => {
      if (nodeId) editor.commands.convertGroup(nodeId)
    },
  },
  {
    id: 'group.ungroup',
    label: '解散分组',
    placements: ['node'],
    nodeTypes: ['group'],
    mutates: true,
    run: ({ editor, nodeId }) => {
      if (nodeId) editor.commands.ungroup(nodeId)
    },
  },
]
