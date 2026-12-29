import { useImageNodeTask } from '@/pages/canvas/hooks/use-canvas-image-data'
import { useContext, useEffect, useRef, useState } from 'react'
import { useStore } from 'zustand'
import { useCanvasEditor, PersistenceContext } from '@/pages/canvas/components/context'
import { operationModels } from '@/pages/canvas/editor/image/operations'
import { imageResultPosition } from '@/pages/canvas/editor/image/result-position'
import { createImageToolOperation } from '@/pages/canvas/editor/image/tool-generation'
import { repaintSettings } from '@/pages/canvas/editor/image/repaint/settings'
import { createImageTask } from '@/services/api/image-generation'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import type { EditorDocument } from '../document/use-editor-document'
import type { EditorPersistence } from '../document/use-editor-persistence'
import type { EditorImages } from './use-editor-images'
import { useNotifications } from '@opengencanvas/ui/components/ui/toast-provider'

export function useLayerCutout(
  doc: EditorDocument,
  persistence: EditorPersistence,
  images: EditorImages,
) {
  const toast = useNotifications()
  const editor = useCanvasEditor(),
    save = useContext(PersistenceContext)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const pending = useRef<{
    layer: string
    url: string
    asset: string
    operation: ReturnType<typeof createImageToolOperation>
  }>(undefined)
  const [waiting, setWaiting] = useState<{ id: string; layer: string; url: string }>()
  const target = useStore(editor.document, (state) => state.nodes.find((n) => n.id === waiting?.id))
  const task = useImageNodeTask(editor, waiting?.id ?? '')
  const { elements, setElements, history } = doc
  useEffect(() => {
    if (!waiting) return
    if (task?.status === 'failed' || task?.status === 'uncertain' || !target) {
      setWaiting(undefined)
      toast.error(
        task?.status === 'uncertain'
          ? '抠图请求结果待确认，请在生成记录查看'
          : '抠图失败或结果节点已删除',
      )
      return
    }
    const result = target.data.result
    if (!result) return
    const layer = elements.find((v) => v.id === waiting.layer)
    if (layer?.type === 'image' && layer.url === waiting.url) {
      history.snapshot()
      setElements((previous) =>
        previous.map((el) =>
          el.id === waiting.layer && el.type === 'image' && el.url === waiting.url
            ? { ...el, url: result.url }
            : el,
        ),
      )
    }
    setWaiting(undefined)
  }, [waiting, target, task?.status, elements, history, setElements, toast])
  async function handleImageCutout() {
    const layer = doc.selectedElement
    if (!save || waiting || lock.current || layer?.type !== 'image') return
    lock.current = true
    setBusy(true)
    try {
      const model = operationModels(editor.read().catalog, 'cutout')[0]
      if (!model) throw new Error('暂无支持抠图的已启用模型')
      const pixels = await images.loadImage(layer.url)
      const area = pixels.naturalWidth * pixels.naturalHeight
      if (area < 262144 || area > 36000000) throw new Error('图层尺寸不符合抠图模型要求')
      if (
        !pending.current ||
        pending.current.layer !== layer.id ||
        pending.current.url !== layer.url
      ) {
        const docId = await persistence.saveForTool()
        if (!docId) return
        const state = editor.read(),
          parent = state.nodes.find((n) => n.id === docId)
        if (!parent) throw new Error('编辑器节点已删除')
        const assetId = parent.data.imageEditor?.elements.find((el) => el.id === layer.id)?.assetId
        let source = state.nodes.find((n) => n.type === 'image' && n.data.result?.id === assetId)
        if (!source) {
          const asset = await images.upload(await images.rasterize(layer.url))
          const n: CanvasNode = {
            id: crypto.randomUUID(),
            type: 'image',
            schemaVersion: 1,
            name: '抠图原图层',
            position: { x: 0, y: 0 },
            data: { text: '', prompt: '', result: asset },
          }
          n.position = imageResultPosition(parent, n, state.nodes, state.catalog)
          editor.commands.insertGraph(
            {
              nodes: [n],
              edges: [
                { id: crypto.randomUUID(), source: docId, target: n.id, derived: true, order: 0 },
              ],
            },
            docId,
          )
          source = n
        }
        const asset = source.data.result!
        const operation = createImageToolOperation(
          editor,
          save.controller,
          { nodeId: source.id, assetId: asset.id, hydration: state.hydration },
          createImageTask,
          '图层抠图',
        )
        pending.current = {
          layer: layer.id,
          url: layer.url,
          asset: asset.id,
          operation,
        }
      }
      const task = pending.current
      const id = await task.operation.run({
        prompt: '',
        settings: repaintSettings(model, undefined, pixels.naturalWidth / pixels.naturalHeight),
        imageOperation: { kind: 'cutout', sourceAssetId: task.asset },
      })
      if (id) {
        setWaiting({ id, layer: layer.id, url: layer.url })
        pending.current = undefined
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '图层抠图失败')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  return { cutoutSubmitting: busy || Boolean(waiting), handleImageCutout }
}
