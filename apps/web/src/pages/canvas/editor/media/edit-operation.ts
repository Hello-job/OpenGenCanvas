import type { CanvasEditor } from '@/pages/canvas/editor/editor'
import type { CanvasSaveController } from '@/pages/canvas/editor/save-controller'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import type { MediaAsset, MediaKind, MediaUploadInput } from '@/types/media'
import { imageResultPosition } from '@/pages/canvas/editor/image/result-position'

export type MediaEditResult = { kind: MediaKind; blob: Blob; label: string }
// Each explicit media edit owns stable output IDs, upload bytes and receipts, then one
// atomic canvas batch. Retrying a save never re-encodes, re-uploads or recreates nodes.
export function createMediaEditOperation(
  editor: CanvasEditor,
  persistence: Pick<CanvasSaveController, 'beforeOperation' | 'flush' | 'rejectExternalWrite'>,
  target: { nodeId: string; assetId: string; hydration: number; kind: 'video' | 'audio' },
  purpose: 'frame' | 'trim' | 'separate' | 'trim-audio',
  upload: (input: MediaUploadInput, bytes: Blob) => Promise<MediaAsset>,
) {
  let prepared:
    | { id: string; input: MediaUploadInput; blob: Blob; label: string; asset?: MediaAsset }[]
    | undefined
  let running = false,
    inserted = false,
    disposed = false
  const source = () => {
    const state = editor.read(),
      node = state.nodes.find((item) => item.id === target.nodeId)
    if (disposed || !state.writable || state.hydration !== target.hydration)
      throw new Error('画布编辑资格已改变，请重新打开工具')
    if (node?.type !== target.kind || node.data.result?.id !== target.assetId)
      throw new Error('原素材已改变或删除')
    return node
  }
  const saved = () => {
    const state = editor.read()
    if (
      disposed ||
      !state.writable ||
      state.hydration !== target.hydration ||
      !prepared?.every((item) => state.nodes.some((node) => node.id === item.id))
    )
      throw new Error('结果节点已删除、撤销或编辑资格已改变')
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
    async run(exportMedia: () => Promise<MediaEditResult[]>) {
      if (running) return
      running = true
      try {
        if (inserted) {
          saved()
          await persistence.flush()
          saved()
          return prepared!.map((item) => item.id)
        }
        source()
        if (!prepared) {
          const outputs = await exportMedia()
          if (
            !outputs.length ||
            (target.kind === 'audio' &&
              (purpose !== 'trim-audio' ||
                outputs.length !== 1 ||
                outputs[0].kind !== 'audio' ||
                outputs[0].blob.type !== 'audio/wav')) ||
            (target.kind === 'video' && purpose === 'trim-audio') ||
            outputs.length > 2 ||
            outputs.some(
              (item) =>
                !item.blob.size ||
                item.blob.size >
                  (item.kind === 'video' ? 256 : item.kind === 'audio' ? 32 : 30) * 1024 * 1024,
            )
          )
            throw new Error('导出素材为空或超过大小限制')
          const access = await persistence.beforeOperation()
          source()
          if (
            editor.read().nodes.length + outputs.length > 1000 ||
            editor.read().edges.length + outputs.length > 4000
          )
            throw new Error('画布节点或连线数量已达上限')
          prepared = outputs.map((item) => ({
            id: crypto.randomUUID(),
            blob: item.blob,
            label: item.label,
            input: {
              ...access,
              requestId: crypto.randomUUID(),
              nodeId: target.nodeId,
              sourceAssetId: target.assetId,
              kind: item.kind,
              purpose:
                purpose === 'separate'
                  ? item.kind === 'audio'
                    ? 'separate-audio'
                    : 'separate-video'
                  : purpose,
            },
          }))
        }
        for (const item of prepared) {
          source()
          item.asset ??= await upload(item.input, item.blob)
          source()
        }
        const original = source(),
          nodes: CanvasNode[] = []
        for (const item of prepared) {
          const node: CanvasNode = {
            id: item.id,
            type: item.input.kind,
            schemaVersion: 1,
            name: `${item.label}-${original.name}`.slice(0, 200),
            position: { x: 0, y: 0 },
            data: { text: '', prompt: '', result: item.asset },
          }
          node.position = imageResultPosition(
            original,
            node,
            [...editor.read().nodes, ...nodes],
            editor.read().catalog,
          )
          nodes.push(node)
        }
        editor.commands.insertGraph(
          {
            nodes,
            edges: nodes.map((node) => ({
              id: crypto.randomUUID(),
              source: original.id,
              target: node.id,
              order: 0,
              derived: true,
            })),
          },
          nodes[0].id,
        )
        inserted = true
        await persistence.flush()
        saved()
        return nodes.map((node) => node.id)
      } catch (error) {
        await persistence.rejectExternalWrite(error)
        throw error
      } finally {
        running = false
      }
    },
  }
}
