import { ImageOperationWorkspace } from '../operation-workspace'
import type { ToolWorkspaceProps } from '@/pages/canvas/components/tools/workspace-context'
export default function CutoutWorkspace(props: ToolWorkspaceProps) {
  return <ImageOperationWorkspace {...props} kind="cutout" />
}
