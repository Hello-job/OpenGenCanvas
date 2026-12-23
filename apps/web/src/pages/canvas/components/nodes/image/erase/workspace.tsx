import type { ToolWorkspaceProps } from '@/pages/canvas/components/tools/workspace-context'
import RepaintWorkspace from '@/pages/canvas/components/nodes/image/repaint/workspace'

export default function EraseWorkspace(props: ToolWorkspaceProps) {
  return <RepaintWorkspace {...props} label="消除" editablePrompt={false} />
}
