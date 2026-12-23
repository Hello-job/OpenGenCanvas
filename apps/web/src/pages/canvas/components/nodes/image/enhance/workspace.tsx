import { ProcessingWorkspace } from '../processing-workspace'
import type { ToolWorkspaceProps } from '@/pages/canvas/components/tools/workspace-context'

export default function EnhanceWorkspace(props: ToolWorkspaceProps) {
  return <ProcessingWorkspace {...props} kind="enhance" />
}
