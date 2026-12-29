import { agentMessages } from '@/i18n/messages/agent'
import type { CanvasEditor } from '@/pages/canvas/editor/editor'
import type { CanvasSaveController } from '@/pages/canvas/editor/save-controller'
import type { AgentMediaOptions } from '@opengencanvas/client/types/agent'

export function createCanvasContextOperation(
  editor: CanvasEditor,
  persistence: Pick<CanvasSaveController, 'beforeOperation'>,
) {
  return {
    async prepare(): Promise<NonNullable<AgentMediaOptions['context']>> {
      const scope = await persistence.beforeOperation()
      const state = editor.read()
      if (!state.writable) throw new Error(agentMessages.canvasOperation.editUnavailable)
      return { canvasId: scope.canvasId, selectedNodeIds: [...state.selectedIds] }
    },
  }
}
