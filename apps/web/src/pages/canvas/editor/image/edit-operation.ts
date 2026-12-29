import type { CanvasEditor } from '@/pages/canvas/editor/editor'
import type { CanvasSaveController } from '@/pages/canvas/editor/save-controller'
import type { ImageAsset } from '@opengencanvas/client/types/image-generation'
import type { CropUploadInput } from '@/types/image-assets'
import { imageResultPosition } from '@/pages/canvas/editor/image/result-position'
import type { CanvasNode } from '@/pages/canvas/editor/document'

// One dialog owns one operation. Unknown uploads retain the exact bytes, input and request ID.
// After insertion, retries only flush the existing node; undo never causes an automatic reinsertion.
export function createImageEditOperation(
  editor: CanvasEditor,
  persistence: Pick<CanvasSaveController, 'beforeOperation' | 'flush' | 'rejectExternalWrite'>,
  target: { nodeId: string; assetId: string; hydration: number },
  upload: (input: CropUploadInput, blob: Blob) => Promise<ImageAsset>,
  label = '裁剪',
) {
  const nodeId = crypto.randomUUID()
  let prepared: { input: CropUploadInput; blob: Blob } | undefined
  let result: ImageAsset | undefined
  let inserted = false
  let running = false
  let disposed = false
  const source = () => {
    const state = editor.read()
    if (disposed || state.hydration !== target.hydration || !state.writable)
      throw new Error(`画布编辑资格已改变，请重新打开${label}`)
    const node = state.nodes.find((n) => n.id === target.nodeId)
    if (node?.type !== 'image' || node.data.result?.id !== target.assetId)
      throw new Error(`原图已改变或删除，请重新打开${label}`)
    if (state.nodes.length >= 1000) throw new Error('画布最多支持 1000 个节点')
    return node
  }
  const ensureSavedResult = () => {
    const state = editor.read()
    if (disposed || !state.writable || state.hydration !== target.hydration)
      throw new Error(`编辑资格已改变，${label}结果尚未确认保存`)
    if (!state.nodes.some((node) => node.id === nodeId)) throw new Error('结果节点已删除或撤销')
  }
  return {
    get frozen() {
      return !!prepared
    },
    get inserted() {
      return inserted
    },
    activate() {
      disposed = false
    },
    dispose() {
      disposed = true
    },
    async run(exportBlob: () => Promise<Blob | null>) {
      if (running) return undefined
      running = true
      try {
        if (inserted) {
          if (disposed || !editor.read().nodes.some((n) => n.id === nodeId))
            throw new Error('结果节点已删除或撤销')
          await persistence.flush()
          ensureSavedResult()
          return nodeId
        }
        source()
        if (!prepared) {
          const blob = await exportBlob()
          if (!blob || blob.size === 0 || blob.size > 30 * 1024 * 1024)
            throw new Error(`${label}图片导出失败或超过 30 MB`)
          const access = await persistence.beforeOperation()
          source()
          prepared = {
            blob,
            input: {
              ...access,
              requestId: crypto.randomUUID(),
              nodeId: target.nodeId,
              sourceAssetId: target.assetId,
            },
          }
        }
        result ??= await upload(prepared.input, prepared.blob)
        const original = source()
        const node: CanvasNode = {
          id: nodeId,
          type: 'image',
          schemaVersion: 1,
          name: `${label}-${original.name}`.slice(0, 200),
          position: { x: 0, y: 0 },
          data: {
            text: '',
            prompt: '',
            result,
            generation: original.data.generation
              ? structuredClone(original.data.generation)
              : undefined,
          },
        }
        node.position = imageResultPosition(
          original,
          node,
          editor.read().nodes,
          editor.read().catalog,
        )
        if (original.data.layerComposition)
          editor.commands.insertGraph(
            {
              nodes: [node],
              edges: [
                {
                  id: crypto.randomUUID(),
                  source: original.id,
                  target: node.id,
                  order: 0,
                  derived: true,
                },
              ],
            },
            node.id,
          )
        else editor.commands.insertNode(node, original.id)
        inserted = true
        await persistence.flush()
        ensureSavedResult()
        return nodeId
      } catch (error) {
        await persistence.rejectExternalWrite(error)
        throw error
      } finally {
        running = false
      }
    },
  }
}
