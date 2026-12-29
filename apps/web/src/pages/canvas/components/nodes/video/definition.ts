import { VideoIcon } from '@opengencanvas/ui/components/icons/product-icons'
import { videoPolicy } from '@/pages/canvas/editor/nodes/video'
import { defineNodeView } from '../registry'
import { VideoNode } from './video-node'
import { VideoEditor } from './video-editor'
import { videoTools, videoWorkspaces } from './tools'

export const videoDefinition = defineNodeView(videoPolicy, {
  label: '视频',
  Icon: VideoIcon,
  Component: VideoNode,
  Editor: VideoEditor,
  tools: videoTools,
  workspaces: videoWorkspaces,
})
