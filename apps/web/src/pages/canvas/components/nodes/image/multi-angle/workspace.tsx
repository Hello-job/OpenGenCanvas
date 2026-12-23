import type { ToolWorkspaceProps } from '@/pages/canvas/components/tools/workspace-context'
import { ProcessingWorkspace } from '../processing-workspace'
export default function MultiAngleWorkspace(props: ToolWorkspaceProps) {
  return <ProcessingWorkspace {...props} kind="multi-angle" />
}
