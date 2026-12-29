import { useCanvasEditor } from '@/pages/canvas/components/context'
import { useI18n } from '@/pages/canvas/components/nodes/image/studio/labels'
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import { DEFAULT_CANVAS } from './canvas-presets'
import { useImageEditorHistory } from './use-image-editor-history'
import type { EditorElement, EditorHistoryEntry, PenDraft } from './types'
import { openEditorDocument } from './open-editor-document'
import { useNotifications } from '@opengencanvas/ui/components/ui/toast-provider'
import type { EditorImages } from '../media/use-editor-images'

export function useEditorDocument(
  nodeId: string,
  loadImage: EditorImages['loadImage'],
  closeImageEditor: () => void,
) {
  const toast = useNotifications()
  const editor = useCanvasEditor()
  const { t } = useI18n()

  const [initialDocument, setInitialDocument] = useState<Awaited<
    ReturnType<typeof openEditorDocument>
  > | null>(null)

  const [elements, setElements] = useState<EditorElement[]>([])

  const [aspect, setAspect] = useState('custom')

  const [background, setBackground] = useState('#ffffff')

  const [prompt, setPrompt] = useState('')

  const [canvasSize, setCanvasSize] = useState({ ...DEFAULT_CANVAS })

  const [penDraft, setPenDraft] = useState<PenDraft | null>(null)

  const penDragRef = useRef<{
    index: number
    handle?: 'in' | 'out'
    moved: boolean
  } | null>(null)

  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const selectedId = selectedIds.length === 1 ? selectedIds[0] : null
  const setSelectedId = useCallback((id: string | null) => setSelectedIds(id ? [id] : []), [])
  const toggleSelection = (id: string) =>
    setSelectedIds((ids) => (ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]))

  const pendingFitToViewportRef = useRef(false)

  const restoreDocument = useCallback(
    (entry: EditorHistoryEntry) => {
      if (
        entry.canvasSize.width !== canvasSize.width ||
        entry.canvasSize.height !== canvasSize.height
      ) {
        pendingFitToViewportRef.current = true
      }
      setElements(entry.elements)
      setSelectedIds((ids) => ids.filter((id) => entry.elements.some((el) => el.id === id)))
      setCanvasSize(entry.canvasSize)
      setAspect(entry.aspect)
      setBackground(entry.background)
    },
    [canvasSize],
  )

  const restorePenDraft = useCallback((draft: PenDraft | null) => {
    penDragRef.current = null
    setPenDraft(draft)
  }, [])

  const history = useImageEditorHistory({
    elements,
    canvasSize,
    aspect,
    background,
    penDraft,
    restoreDocument,
    restorePenDraft,
  })

  const updateBackground = (color: string) => {
    if (color === background) return
    history.snapshotPropertyChange()
    setBackground(color)
  }

  const selectedElement = selectedId ? (elements.find((el) => el.id === selectedId) ?? null) : null

  const onOpenError = useEffectEvent(() => {
    toast.error(t('canvas.imageEditor.loadError'))
    closeImageEditor()
  })

  useEffect(() => {
    let cancelled = false
    void openEditorDocument(editor, nodeId, loadImage).then(
      (document) => {
        if (cancelled) return
        setElements(document.elements)
        setAspect(document.aspect)
        setBackground(document.background)
        setCanvasSize(document.canvasSize)
        setPrompt(document.prompt)
        setInitialDocument(document)
        pendingFitToViewportRef.current = true
      },
      () => {
        if (!cancelled) onOpenError()
      },
    )
    return () => {
      cancelled = true
    }
  }, [editor, nodeId, loadImage])

  const dirty = Boolean(
    initialDocument &&
    (elements !== initialDocument.elements ||
      aspect !== initialDocument.aspect ||
      background !== initialDocument.background ||
      canvasSize.width !== initialDocument.canvasSize.width ||
      canvasSize.height !== initialDocument.canvasSize.height ||
      prompt !== initialDocument.prompt),
  )
  return {
    elements,
    setElements,
    selectedIds,
    selectedId,
    selectedElement,
    setSelectedId,
    setSelectedIds,
    toggleSelection,
    aspect,
    setAspect,
    canvasSize,
    setCanvasSize,
    background,
    updateBackground,
    prompt,
    setPrompt,
    initialDocument,
    setInitialDocument,
    dirty,
    history,
    penDraft,
    setPenDraft,
    penDragRef,
    pendingFitToViewportRef,
  }
}
export type EditorDocument = ReturnType<typeof useEditorDocument>
