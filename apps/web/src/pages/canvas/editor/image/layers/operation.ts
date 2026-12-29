import { replaceEqualDeep } from '@tanstack/react-query'
import type { CanvasEditor } from '@/pages/canvas/editor/editor'
import type { CanvasSaveController } from '@/pages/canvas/editor/save-controller'
import { createImageEditOperation } from '@/pages/canvas/editor/image/edit-operation'
import type { components } from '@opengencanvas/contracts'
import type { ImageAsset } from '@opengencanvas/client/types/image-generation'
import type { LayerComposition } from './document'

export function createLayerMergeOperation(
  editor: CanvasEditor,
  persistence: Pick<CanvasSaveController, 'beforeOperation' | 'flush' | 'rejectExternalWrite'>,
  nodeId: string,
  upload: (
    input: components['schemas']['CompositionUploadInput'],
    blob: Blob,
  ) => Promise<ImageAsset>,
) {
  const node = editor.read().nodes.find((n) => n.id === nodeId)
  if (!node?.data.result || !node.data.layerComposition) throw new Error('分层文档不可用')
  const frozen: LayerComposition = structuredClone(node.data.layerComposition)
  const base = createImageEditOperation(
    editor,
    persistence,
    { nodeId, assetId: node.data.result.id, hydration: editor.read().hydration },
    (input, blob) => upload({ ...input, composition: frozen }, blob),
    '合成',
  )
  return {
    get frozen() {
      return base.frozen
    },
    get inserted() {
      return base.inserted
    },
    activate: base.activate,
    dispose: base.dispose,
    run: async (exportBlob: () => Promise<Blob>) => {
      if (
        !base.inserted &&
        replaceEqualDeep(
          frozen,
          editor.read().nodes.find((n) => n.id === nodeId)?.data.layerComposition,
        ) !== frozen
      )
        throw new Error('图层已改变，请重新合成')
      return base.run(exportBlob)
    },
  }
}
