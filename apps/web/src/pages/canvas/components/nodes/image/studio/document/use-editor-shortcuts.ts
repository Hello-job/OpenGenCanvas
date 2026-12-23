import { useEffect, useEffectEvent, useRef } from 'react'
import type { EditorElement } from './types'
import type { EditorDocument } from './use-editor-document'
import type { DrawingOptions } from '../tools/use-drawing-options'
import type { LayerCommands } from '../layers/use-layer-commands'
import type { EditorPersistence } from './use-editor-persistence'
import type { ImageSources } from '../media/use-image-sources'
import type { PenTool } from '../tools/use-pen-tool'

export function useEditorShortcuts(
  doc: EditorDocument,
  options: DrawingOptions,
  layers: LayerCommands,
  sources: ImageSources,
  persistence: EditorPersistence,
  commitPenDraft: PenTool['commitPenDraft'],
  enabled: boolean,
) {
  const { elements, selectedIds, canvasSize, penDraft, setPenDraft } = doc
  const { undo, redo, discardPenHistory } = doc.history
  const { activeTool, setActiveTool, createTextElement } = options
  const { deleteSelectedElement, pasteLayers } = layers
  const { importFiles } = sources
  const { saveDialog, setSaveDialog, loading } = persistence

  const copiedLayers = useRef<{ key: string; layers: EditorElement[] } | null>(null)

  useEffect(() => {
    if (!enabled) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        saveDialog ||
        loading ||
        document.querySelector('[role="alertdialog"], [data-image-editor-dialog], [role="menu"]')
      )
        return
      const target = event.target as HTMLElement | null
      const tag = target?.tagName?.toLowerCase() ?? ''
      const key = event.key.toLowerCase()
      const withModifier = event.metaKey || event.ctrlKey
      const isHistoryShortcut = withModifier && (key === 'z' || key === 'y')
      const isEditable =
        target?.isContentEditable || tag === 'input' || tag === 'textarea' || tag === 'select'
      const isRange = target instanceof HTMLInputElement && target.type === 'range'
      if (isEditable && !(isHistoryShortcut && isRange)) return
      if (penDraft && activeTool === 'pen') {
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          discardPenHistory()
          setPenDraft(null)
          return
        }
        if (event.key === 'Enter' && penDraft.anchors.length >= 2) {
          event.preventDefault()
          event.stopPropagation()
          const draft = penDraft
          commitPenDraft(draft)
          setPenDraft(null)
          return
        }
      }
      if (withModifier && key === 's') {
        event.preventDefault()
        setSaveDialog('save')
        return
      }
      if (isHistoryShortcut) {
        event.preventDefault()
        event.stopPropagation()
        if (event.shiftKey || key === 'y') redo()
        else undo()
        return
      }
      if (event.key !== 'Delete' && event.key !== 'Backspace') return
      event.preventDefault()
      event.stopPropagation()
      deleteSelectedElement()
    }
    window.addEventListener('keydown', onKeyDown, { capture: true })
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true })
  }, [
    activeTool,
    commitPenDraft,
    discardPenHistory,
    saveDialog,
    deleteSelectedElement,
    loading,
    undo,
    redo,
    enabled,
    penDraft,
    setPenDraft,
    setSaveDialog,
  ])

  const handleClipboard = useEffectEvent((event: ClipboardEvent) => {
    const target = event.target
    if (
      loading ||
      document.querySelector('[role="alertdialog"], [data-image-editor-dialog], [role="menu"]') ||
      (target instanceof Element &&
        target.closest('input,textarea,select,[contenteditable="true"]'))
    )
      return
    const data = event.clipboardData
    if (!data) return
    const mime = 'application/x-tamen-layer-id'
    if (event.type === 'copy') {
      const layers = elements.filter((el) => selectedIds.includes(el.id))
      if (!layers.length) return
      copiedLayers.current = { key: crypto.randomUUID(), layers }
      data.setData(mime, copiedLayers.current.key)
      data.setData(
        'text/plain',
        layers
          .map((layer) => {
            if (layer.type === 'image') return layer.url
            return layer.type === 'text' ? layer.text : layer.type
          })
          .join('\n'),
      )
    } else if (copiedLayers.current && data.getData(mime) === copiedLayers.current.key) {
      pasteLayers(copiedLayers.current.layers)
    } else if (data.files.length) {
      void importFiles(Array.from(data.files))
    } else {
      const text = data.getData('text/plain')
      if (!text.trim()) return
      setActiveTool('selection')
      createTextElement({ x: canvasSize.width / 2, y: canvasSize.height / 2 }, text)
    }
    event.preventDefault()
    event.stopPropagation()
  })
  useEffect(() => {
    if (!enabled) return
    const dispatch = (event: ClipboardEvent) => handleClipboard(event)
    document.addEventListener('copy', dispatch, true)
    document.addEventListener('paste', dispatch, true)
    return () => {
      document.removeEventListener('copy', dispatch, true)
      document.removeEventListener('paste', dispatch, true)
    }
  }, [enabled])
}
