import type { CanvasEditor } from '@/pages/canvas/editor/editor'
import type { CanvasSaveController } from '@/pages/canvas/editor/save-controller'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import type { ImageAsset } from '@opengencanvas/client/types/image-generation'
import type { CropUploadInput } from '@/types/image-assets'
import { defaultStoryboard, layoutStoryboard } from '@/pages/canvas/editor/storyboard/layout'
import { imageResultPosition } from '../result-position'
export type GridResult = { id: string; blob: Blob; width: number; height: number }
export function createGridSplitOperation(
  editor: CanvasEditor,
  persistence: Pick<CanvasSaveController, 'beforeOperation' | 'flush' | 'rejectExternalWrite'>,
  target: { nodeId: string; assetId: string; hydration: number },
  upload: (input: CropUploadInput, blob: Blob) => Promise<ImageAsset>,
) {
  const groupId = crypto.randomUUID()
  let prepared:
    | {
        rows: number
        columns: number
        items: {
          id: string
          input: CropUploadInput
          blob: Blob
          asset?: ImageAsset
          label: string
        }[]
      }
    | undefined
  let running = false,
    inserted = false,
    disposed = false
  const source = () => {
    const state = editor.read(),
      node = state.nodes.find((n) => n.id === target.nodeId)
    if (disposed || !state.writable || state.hydration !== target.hydration)
      throw new Error('编辑资格已改变，请重新打开宫格切图')
    if (node?.type !== 'image' || node.data.result?.id !== target.assetId)
      throw new Error('原图已改变或删除')
    return node
  }
  const checkSaved = () => {
    if (
      disposed ||
      !editor.read().writable ||
      editor.read().hydration !== target.hydration ||
      !editor.read().nodes.some((n) => n.id === groupId)
    )
      throw new Error('分镜组已撤销、删除或编辑资格已改变')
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
    async run(
      rows: number,
      columns: number,
      exportImages: () => Promise<GridResult[]>,
      progress: (done: number, total: number) => void = () => {},
    ) {
      if (running) return
      running = true
      try {
        if (inserted) {
          checkSaved()
          await persistence.flush()
          checkSaved()
          return groupId
        }
        source()
        if (!prepared) {
          if (
            !Number.isInteger(rows) ||
            !Number.isInteger(columns) ||
            rows < 1 ||
            rows > 5 ||
            columns < 1 ||
            columns > 5
          )
            throw new Error('宫格尺寸无效')
          const results = await exportImages()
          if (
            !results.length ||
            results.length > rows * columns ||
            results.some((r) => !r.blob.size || r.blob.size > 30 * 1024 * 1024)
          )
            throw new Error('切片无效或超过 30 MB')
          if (
            editor.read().nodes.length + results.length + 1 > 1000 ||
            editor.read().edges.length + results.length > 4000
          )
            throw new Error('画布节点或连线数量已达上限')
          const access = await persistence.beforeOperation()
          source()
          prepared = {
            rows,
            columns,
            items: results.map((r) => ({
              id: crypto.randomUUID(),
              label: r.id,
              blob: r.blob,
              input: {
                ...access,
                requestId: crypto.randomUUID(),
                nodeId: target.nodeId,
                sourceAssetId: target.assetId,
              },
            })),
          }
        }
        for (const [index, item] of prepared.items.entries()) {
          source()
          item.asset ??= await upload(item.input, item.blob)
          source()
          progress(index + 1, prepared.items.length)
        }
        const original = source(),
          grid = defaultStoryboard(prepared.rows, prepared.columns)
        grid.slots = grid.slots.map((_, index) => prepared!.items[index]?.id ?? null)
        const group: CanvasNode = {
          id: groupId,
          type: 'storyboard',
          schemaVersion: 1,
          name: '分镜组',
          position: { x: 0, y: 0 },
          data: { text: '', prompt: '', storyboard: grid },
        }
        group.position = imageResultPosition(
          original,
          group,
          editor.read().nodes,
          editor.read().catalog,
        )
        const children: CanvasNode[] = prepared.items.map((item) => ({
          id: item.id,
          type: 'image',
          schemaVersion: 1,
          name: `切图 ${item.label}`,
          position: { x: 0, y: 0 },
          data: { text: '', prompt: '', result: item.asset },
        }))
        editor.commands.insertGraph(
          {
            nodes: layoutStoryboard(group, [group, ...children]),
            edges: children.map((node) => ({
              id: crypto.randomUUID(),
              source: original.id,
              target: node.id,
              order: 0,
            })),
          },
          groupId,
        )
        inserted = true
        await persistence.flush()
        checkSaved()
        return groupId
      } catch (error) {
        await persistence.rejectExternalWrite(error)
        throw error
      } finally {
        running = false
      }
    },
  }
}
