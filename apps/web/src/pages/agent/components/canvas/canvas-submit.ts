import { agentMessages } from '@/i18n/messages/agent'
import { imageInput } from '@/pages/canvas/editor/image/generation'
import type { CanvasEditor } from '@/pages/canvas/editor/editor'
import type { AgentMediaRequest } from '@opengencanvas/client/types/agent'

export const sameParameters = (a: Record<string, unknown>, b: Record<string, unknown>) => {
  const keys = Object.keys(a)
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && a[key] === b[key])
  )
}

// A recovered receipt is never authority to submit from a copied or read-only tab.
export function validateCanvasReplay(
  editor: CanvasEditor,
  request: AgentMediaRequest,
  nodeID: string,
) {
  const current = editor.read()
  if (
    !current.writable ||
    !current.nodes.some((node) => node.id === nodeID && node.type === request.kind)
  )
    throw new Error(agentMessages.canvasOperation.batchNodeUnavailable)
  const input = imageInput(
    current,
    current.catalog,
    nodeID,
    'generate',
    request.styleReferenceAssetIds,
  )
  if (
    input.prompt !== request.prompt ||
    input.modelId !== request.modelId ||
    input.templateRevision !== request.modelRevision ||
    !sameParameters(input.parameters, request.parameters) ||
    (request.canvasOperationId
      ? JSON.stringify(input.inputAssetIds) !== JSON.stringify(request.inputAssetIds ?? [])
      : input.inputAssetIds.length !== 1) ||
    editor.images.read().nodeTasks[nodeID]
  )
    throw new Error(agentMessages.canvasOperation.batchReplayChanged)
}
