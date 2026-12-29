import { useContext, useRef, useState } from 'react'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import { imageResultPosition } from '@/pages/canvas/editor/image/result-position'
import { useCanvasEditor, PersistenceContext } from '@/pages/canvas/components/context'
import { canvasToBlob } from '../export/download'
import type { EditorImages } from '../media/use-editor-images'
import type { EditorDocument } from './use-editor-document'
import { useNotifications } from '@opengencanvas/ui/components/ui/toast-provider'
export function useEditorPersistence(
  doc: EditorDocument,
  images: EditorImages,
  render: () => Promise<HTMLCanvasElement>,
  nodeId: string,
  close: () => void,
  onBusy?: (v: boolean) => void,
) {
  const toast = useNotifications()
  const editor = useCanvasEditor(),
    save = useContext(PersistenceContext),
    [initial] = useState(() => editor.read())
  const [saveDialog, setSaveDialog] = useState<'save' | 'exit' | null>(null),
    [loading, setLoading] = useState(false),
    working = useRef(false)
  const original = initial.nodes.find((n) => n.id === nodeId)
  const target = useRef(original?.data.imageEditor ? nodeId : crypto.randomUUID())
  const last = useRef(original?.data.imageEditor),
    lastAsset = useRef(original?.data.result?.id)
  const carried = useRef(new Map<string, string>()),
    merged = useRef<{
      key: string
      blob: Blob
      asset?: Awaited<ReturnType<EditorImages['upload']>>
    }>(undefined)
  function current() {
    const state = editor.read(),
      source = state.nodes.find((n) => n.id === nodeId),
      out = state.nodes.find((n) => n.id === target.current)
    if (
      !save ||
      !state.writable ||
      state.hydration !== initial.hydration ||
      !source ||
      (!original?.data.imageEditor && source.data.result?.id !== original?.data.result?.id) ||
      JSON.stringify(out?.data.imageEditor) !== JSON.stringify(last.current) ||
      (out && out.data.result?.id !== lastAsset.current)
    )
      throw new Error('原图、编辑文档或编辑资格已改变，请重新打开编辑器')
    return { state, source, out }
  }
  async function persist() {
    if (!save || !doc.initialDocument) throw new Error('编辑器尚未就绪')
    current()
    await save.controller.beforeOperation()
    current()
    const elements: NonNullable<CanvasNode['data']['imageEditor']>['elements'] = []
    for (const el of doc.elements) {
      if (el.type !== 'image') {
        elements.push({ ...el })
        continue
      }
      const { url, ...layer } = el
      let id =
        /^\/api\/v1\/image-assets\/([\da-f-]{36})$/.exec(url)?.[1] ?? carried.current.get(url)
      if (!id) {
        if (!url.startsWith('blob:') && !url.startsWith('data:image/'))
          throw new Error('图片素材来源无效')
        id = (await images.upload(await images.rasterize(url))).id
        carried.current.set(url, id)
      }
      elements.push({ ...layer, assetId: id })
    }
    const document = {
      version: 1 as const,
      width: doc.canvasSize.width,
      height: doc.canvasSize.height,
      background: doc.background,
      aspect: doc.aspect,
      elements,
    }
    if (new TextEncoder().encode(JSON.stringify(document)).length > 126000)
      throw new Error('图层数据超过画布单节点上限')
    const key = JSON.stringify([document, doc.prompt])
    if (key !== merged.current?.key) {
      const blob = await canvasToBlob(await render(), 'image/png')
      if (!blob) throw new Error('合成预览导出失败')
      merged.current = { key, blob }
    }
    const pending = merged.current
    pending.asset ??= await images.upload(pending.blob)
    const { state, source, out } = current(),
      data = {
        ...out?.data,
        text: '',
        prompt: doc.prompt,
        imageEditor: document,
        result: pending.asset,
      }
    if (out) editor.commands.saveImageEditor(out.id, data)
    else {
      const node: CanvasNode = {
        id: target.current,
        type: 'image',
        schemaVersion: 1,
        name: '图片编辑器',
        position: { x: 0, y: 0 },
        data,
      }
      node.position = imageResultPosition(source, node, state.nodes, state.catalog)
      editor.commands.insertGraph(
        {
          nodes: [node],
          edges: [
            { source: nodeId, target: node.id, id: crypto.randomUUID(), derived: true, order: 0 },
          ],
        },
        nodeId,
      )
    }
    last.current = document
    lastAsset.current = pending.asset.id
    await save.controller.flush()
    current()
    doc.setInitialDocument({
      elements: doc.elements,
      background: doc.background,
      canvasSize: doc.canvasSize,
      aspect: doc.aspect,
      prompt: doc.prompt,
    })
    return target.current
  }
  async function perform(after: 'save' | 'exit') {
    if (working.current) return
    working.current = true
    setLoading(true)
    onBusy?.(true)
    try {
      const id = await persist()
      setSaveDialog(null)
      onBusy?.(false)
      if (after === 'exit') close()
      return id
    } catch (e) {
      await save?.controller.rejectExternalWrite(e)
      toast.error(e instanceof Error ? e.message : '编辑器保存失败')
    } finally {
      working.current = false
      setLoading(false)
      onBusy?.(false)
    }
  }
  return {
    loading,
    saveDialog,
    setSaveDialog,
    handleSave: (shouldClose = true) => perform(shouldClose ? 'exit' : 'save'),
    saveForTool: () => perform('save'),
    requestClose: () => (doc.dirty ? setSaveDialog('exit') : close()),
    discardAndClose: close,
  }
}
export type EditorPersistence = ReturnType<typeof useEditorPersistence>
