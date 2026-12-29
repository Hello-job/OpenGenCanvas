import { useCanvasEditor } from '@/pages/canvas/components/context'
import { useStore } from 'zustand'
import { useI18n } from '@/pages/canvas/components/nodes/image/studio/labels'
import { useCallback, useMemo, useRef } from 'react'
import type { ImageElement } from '../document/types'
import { useNotifications } from '@opengencanvas/ui/components/ui/toast-provider'
import type { EditorDocument } from '../document/use-editor-document'
import type { EditorImages } from './use-editor-images'
import type { DrawingOptions } from '../tools/use-drawing-options'
import type { LayerCommands } from '../layers/use-layer-commands'

export function useImageSources(
  doc: EditorDocument,
  images: EditorImages,
  setActiveTool: DrawingOptions['setActiveTool'],
  updateImageById: LayerCommands['updateImageById'],
  nodeId: string,
) {
  const toast = useNotifications()
  const { t } = useI18n()
  const editor = useCanvasEditor()
  const nodes = useStore(editor.document, (state) => state.nodes)
  const edges = useStore(editor.document, (state) => state.edges)
  const { canvasSize, setElements, setSelectedIds } = doc
  const { snapshot } = doc.history
  const { loadImage, uploadMedia } = images

  const imageInputRef = useRef<HTMLInputElement | null>(null)

  const makeImageLayer = useCallback(
    async (source: string) => {
      const url = source
      const img = await loadImage(url)
      const scale = Math.min(
        1,
        canvasSize.width / img.naturalWidth,
        canvasSize.height / img.naturalHeight,
      )
      const width = img.naturalWidth * scale
      const height = img.naturalHeight * scale
      const element: ImageElement = {
        id: crypto.randomUUID(),
        type: 'image',
        x: (canvasSize.width - width) / 2,
        y: (canvasSize.height - height) / 2,
        width,
        height,
        url,
        stroke: 'transparent',
        strokeWidth: 0,
      }
      return element
    },
    [canvasSize.height, canvasSize.width, loadImage],
  )
  const insertImages = useCallback(
    (layers: ImageElement[]) => {
      snapshot()
      setElements((previous) => [...previous, ...layers])
      setActiveTool('selection')
      setSelectedIds(layers.map((layer) => layer.id))
    },
    [setActiveTool, setElements, setSelectedIds, snapshot],
  )
  const addImageFromUrl = useCallback(
    async (url: string) => {
      insertImages([await makeImageLayer(url)])
    },
    [insertImages, makeImageLayer],
  )

  const canvasImages = useMemo(
    () =>
      nodes.flatMap((node) => {
        const thumb = node.type === 'image' ? node.data.result?.url : undefined
        return thumb ? [{ id: node.id, title: node.name, thumb }] : []
      }),
    [nodes],
  )

  const linkedImages = useMemo(() => {
    const sources = new Map(nodes.map((node) => [node.id, node]))
    return edges
      .filter((edge) => edge.target === nodeId)
      .flatMap((edge) => {
        const source = sources.get(edge.source)
        const thumb = source?.type === 'image' ? source.data.result?.url : undefined
        return thumb ? [{ id: edge.id, title: source?.name ?? '', thumb }] : []
      })
  }, [edges, nodes, nodeId])

  const importFiles = async (files: File[]) => {
    const images = files.filter((file) => file.type.startsWith('image/'))
    if (!images.length) return
    try {
      const layers = await Promise.all(
        images.map(async (file) => makeImageLayer(await uploadMedia(file))),
      )
      insertImages(layers)
    } catch {
      toast.error(t('canvas.imageEditor.uploadError'))
    }
  }

  async function replaceImage(id: string, file: File) {
    try {
      const url = await uploadMedia(file)
      await loadImage(url)
      snapshot()
      updateImageById(id, { url })
    } catch {
      toast.error(t('canvas.imageEditor.uploadError'))
    }
  }
  return {
    imageInputRef,
    canvasImages,
    linkedImages,
    importFiles,
    addImageFromUrl,
    replaceImage,
  }
}
export type ImageSources = ReturnType<typeof useImageSources>
