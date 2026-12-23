import { useLayerCutout } from './media/use-layer-cutout'
import { useEditorGeneration } from './use-editor-generation'
import { useCanvasEditor } from '@/pages/canvas/components/context'
import { type ToolWorkspaceProps } from '@/pages/canvas/components/tools/workspace-context'
import { useStore } from 'zustand'
import { useEditorImages } from './media/use-editor-images'
import { useEditorDocument } from './document/use-editor-document'
import { useEditorShortcuts } from './document/use-editor-shortcuts'
import { useLayerCommands } from './layers/use-layer-commands'
import { useStageViewport } from './stage/use-stage-viewport'
import { useDrawingOptions } from './tools/use-drawing-options'
import { usePenTool } from './tools/use-pen-tool'
import { useDrawingGestures } from './tools/use-drawing-gestures'
import { useImageSources } from './media/use-image-sources'
import { useImageCrop } from './media/use-image-crop'
import { useEditorExport } from './export/use-editor-export'
import { useEditorPersistence } from './document/use-editor-persistence'

export function useEditorSession({ nodeId, onClose, onBusyChange }: ToolWorkspaceProps) {
  const editor = useCanvasEditor()
  const currentNode = useStore(editor.document, (s) => s.nodes.find((n) => n.id === nodeId))
  const images = useEditorImages()
  const close = onClose
  const doc = useEditorDocument(nodeId, images.loadImage, close)
  const options = useDrawingOptions(doc)
  const layers = useLayerCommands(doc, options.setActiveTool)
  const viewport = useStageViewport(doc, Boolean(currentNode))
  const pen = usePenTool(doc, options)
  const crop = useImageCrop(
    doc,
    options.activeTool,
    viewport.getPointerFromEvent,
    images.loadImage,
    layers.updateImageById,
  )
  const gestures = useDrawingGestures(doc, options, pen, Boolean(crop.imageCrop))
  const sources = useImageSources(
    doc,
    images,
    options.setActiveTool,
    layers.updateImageById,
    nodeId,
  )

  const downloads = useEditorExport(doc, images.loadImage)
  const persistence = useEditorPersistence(
    doc,
    images,
    downloads.renderImage,
    nodeId,
    onClose,
    onBusyChange,
  )
  const generation = useEditorGeneration(doc, persistence, onClose)
  const cutout = useLayerCutout(doc, persistence, images)
  useEditorShortcuts(
    doc,
    options,
    layers,
    sources,
    persistence,
    pen.commitPenDraft,
    Boolean(currentNode),
  )
  return currentNode
    ? {
        doc,
        options,
        layers,
        viewport,
        pen,
        crop,
        gestures,
        sources,
        cutout,
        persistence,
        downloads,
        generation,
        images,
      }
    : null
}
export type EditorSession = NonNullable<ReturnType<typeof useEditorSession>>
