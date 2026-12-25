import { timelineWorkspaceTarget } from '../../../editor/video/timeline-media'
import { isTimelineNode } from '../../../editor/video/timeline-node'
import { lazy } from 'react'
import { Film, Scissors, Camera, Split, Maximize } from 'lucide-react'
import type { ToolWorkspaceDefinition } from '@/pages/canvas/components/tools/workspace-context'
import type { ToolDefinition } from '@/pages/canvas/editor/tool-registry'
import { VideoFrameTrigger } from './frame-trigger'
export const videoWorkspaces: readonly ToolWorkspaceDefinition[] = [
  {
    id: 'video.timeline',
    resolveTarget: timelineWorkspaceTarget,
    label: '视频剪辑',
    Icon: Film,
    Component: lazy(() => import('../production/timeline')),
  },
  {
    id: 'video.trim',
    label: '裁剪',
    Icon: Scissors,
    Component: lazy(() => import('./trim/workspace')),
  },
  {
    id: 'video.frame',
    label: '截帧',
    Icon: Camera,
    Trigger: VideoFrameTrigger,
    Component: lazy(() => import('./processing-workspace')),
  },
  {
    id: 'video.separate',
    label: '音画分离',
    Icon: Split,
    Component: lazy(() => import('./separate-workspace')),
  },
  {
    id: 'video.preview',
    label: '预览',
    Icon: Maximize,
    readOnly: true,
    Component: lazy(() => import('./preview-workspace')),
  },
]
export const videoTools: readonly ToolDefinition[] = [
  ...videoWorkspaces.map((tool): ToolDefinition => ({
    id: tool.id,
    label: tool.label!,
    placements: ['node'],
    nodeTypes: ['video'],
    mutates: !tool.readOnly,
    disabled: ({ editor, nodeId, openWorkspace }) => {
      const node = editor.read().nodes.find((n) => n.id === nodeId)
      return (
        !openWorkspace ||
        (isTimelineNode(node)
          ? tool.id !== 'video.timeline'
          : node?.data.result?.contentType !== 'video/mp4')
      )
    },
    run: ({ nodeId, openWorkspace }) => {
      if (nodeId) openWorkspace?.(tool.id, nodeId)
    },
  })),
  {
    id: 'video.download',
    label: '下载',
    placements: ['node'],
    nodeTypes: ['video'],
    mutates: false,
    disabled: ({ editor, nodeId }) =>
      editor.read().nodes.find((node) => node.id === nodeId)?.data.result?.contentType !==
      'video/mp4',
    run: ({ editor, nodeId, download }) => {
      const asset = editor.read().nodes.find((node) => node.id === nodeId)?.data.result
      if (asset?.contentType === 'video/mp4') download(`${asset.url}?download=1`)
    },
  },
]
