import type { ToolWorkspaceProps } from '@/pages/canvas/components/tools/workspace-context'
import { useEditorSession } from './use-editor-session'
import { EditorWorkspace } from './editor-workspace'
export default function ImageStudio(p: ToolWorkspaceProps) {
  const session = useEditorSession(p)
  return session ? <EditorWorkspace session={session} /> : null
}
