import type { ToolWorkspaceProps } from '@/pages/canvas/components/tools/workspace-context'
import VideoProcessingWorkspace from './processing-workspace'
export default function SeparateWorkspace(props: ToolWorkspaceProps) {
  return <VideoProcessingWorkspace {...props} purpose="separate" />
}
