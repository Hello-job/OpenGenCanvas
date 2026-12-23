import type { ToolDefinition } from '@/pages/canvas/editor/tool-registry'

export const storyboardTools: readonly ToolDefinition[] = [
  {
    id: 'storyboard.clear',
    label: '清空分镜',
    placements: ['node'],
    nodeTypes: ['storyboard'],
    mutates: true,
    run: ({ editor, nodeId }) => {
      if (nodeId) editor.commands.clearStorySlots(nodeId)
    },
  },
  {
    id: 'storyboard.group',
    label: '转为普通分组',
    placements: ['node'],
    nodeTypes: ['storyboard'],
    mutates: true,
    run: ({ editor, nodeId }) => {
      if (nodeId) editor.commands.convertGroup(nodeId)
    },
  },
  {
    id: 'storyboard.ungroup',
    label: '解散分镜组',
    placements: ['node'],
    nodeTypes: ['storyboard'],
    mutates: true,
    run: ({ editor, nodeId }) => {
      if (nodeId) editor.commands.ungroup(nodeId)
    },
  },
]
