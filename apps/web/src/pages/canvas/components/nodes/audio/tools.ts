import { lazy } from 'react'
import { Scissors } from 'lucide-react'
import type { ToolDefinition } from '@/pages/canvas/editor/tool-registry'
import type { ToolWorkspaceDefinition } from '@/pages/canvas/components/tools/workspace-context'
import { isAudioAsset } from '@/pages/canvas/editor/audio/assets'

export const audioWorkspaces: readonly ToolWorkspaceDefinition[] = [
  {
    id: 'audio.trim',
    label: '裁剪',
    Icon: Scissors,
    Component: lazy(() => import('./trim-workspace')),
  },
]
export const audioTools: readonly ToolDefinition[] = [
  {
    id: 'audio.trim',
    label: '裁剪',
    placements: ['node'],
    nodeTypes: ['audio'],
    mutates: true,
    disabled: ({ editor, nodeId, openWorkspace }) =>
      !openWorkspace ||
      !isAudioAsset(editor.read().nodes.find((node) => node.id === nodeId)?.data.result),
    run: ({ nodeId, openWorkspace }) => {
      if (nodeId) openWorkspace?.('audio.trim', nodeId)
    },
  },
  {
    id: 'audio.download',
    label: '下载',
    placements: ['node'],
    nodeTypes: ['audio'],
    mutates: false,
    disabled: ({ editor, nodeId }) =>
      !isAudioAsset(editor.read().nodes.find((node) => node.id === nodeId)?.data.result),
    run: ({ editor, nodeId, download }) => {
      const asset = editor.read().nodes.find((node) => node.id === nodeId)?.data.result
      if (isAudioAsset(asset)) download(`${asset.url}?download=1`)
    },
  },
]
