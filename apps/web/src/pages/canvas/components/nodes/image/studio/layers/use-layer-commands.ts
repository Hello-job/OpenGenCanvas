import { useCallback } from 'react'
import { shallow } from 'zustand/shallow'
import { getBoundsCenter, scaleElement, translateElement } from '../document/geometry'
import { getBounds } from '../fabric/element-bounds'
import type { EditorElement, ImageElement, TextElement } from '../document/types'
import type { EditorDocument } from '../document/use-editor-document'
import type { DrawingOptions } from '../tools/use-drawing-options'

export function useLayerCommands(
  doc: EditorDocument,
  setActiveTool: DrawingOptions['setActiveTool'],
) {
  const {
    elements,
    setElements,
    selectedElement,
    selectedId,
    selectedIds,
    setSelectedId,
    setSelectedIds,
    canvasSize,
  } = doc
  const { snapshot, snapshotPropertyChange } = doc.history

  const updateLayerProperties = (next: EditorElement) => {
    if (!selectedElement || shallow(selectedElement, next)) return
    snapshotPropertyChange()
    setElements((previous) => previous.map((el) => (el.id === selectedElement.id ? next : el)))
  }

  const updateSelectedText = (patch: Partial<TextElement>) => {
    if (selectedElement?.type === 'text') {
      updateLayerProperties({ ...selectedElement, ...patch })
    }
  }

  const updateSelectedShape = (patch: Partial<EditorElement>) => {
    const shape = selectedElement
    if (!shape || shape.type === 'text' || shape.type === 'image') return
    const next = { ...shape, ...patch } as EditorElement
    const pathPoints = shape.type === 'path' || shape.type === 'pen' ? shape.points : undefined
    if (pathPoints?.length) {
      const points = pathPoints.map((point) => {
        if (!point.stroke && !point.strokeWidth) return point
        const stroke = patch.stroke || point.stroke
        const strokeWidth = patch.strokeWidth ?? point.strokeWidth
        if (stroke === point.stroke && strokeWidth === point.strokeWidth) {
          return point
        }
        return { ...point, stroke, strokeWidth }
      })
      if (points.some((point, index) => point !== pathPoints[index])) {
        updateLayerProperties({ ...next, points } as EditorElement)
        return
      }
    }
    updateLayerProperties(next)
  }

  const updateImageById = useCallback(
    (id: string, patch: Partial<ImageElement>) => {
      setElements((prev) =>
        prev.map((el) => {
          if (el.id !== id || el.type !== 'image') return el
          return { ...el, ...patch }
        }),
      )
    },
    [setElements],
  )

  const updateSelectedImage = (patch: Partial<ImageElement>) => {
    if (selectedElement?.type === 'image') {
      updateLayerProperties({ ...selectedElement, ...patch })
    }
  }

  const deleteSelectedElement = useCallback(() => {
    const removable = elements.filter((el) => !el.locked && selectedIds.includes(el.id))
    if (!removable.length) return
    snapshot()
    setElements((previous) => previous.filter((el) => !removable.includes(el)))
    setSelectedIds([])
  }, [elements, selectedIds, setElements, setSelectedIds, snapshot])

  const moveLayerToIndex = useCallback(
    (layerId: string, nextIndex: number) => {
      setElements((prev) => {
        const fromIndex = prev.findIndex((el) => el.id === layerId)
        if (fromIndex === -1) return prev
        const clampedIndex = Math.max(0, Math.min(prev.length - 1, nextIndex))
        if (fromIndex === clampedIndex) return prev
        const next = [...prev]
        const [item] = next.splice(fromIndex, 1)
        next.splice(clampedIndex, 0, item)
        return next
      })
    },
    [setElements],
  )

  const resetSelectedLayer = useCallback(() => {
    if (!selectedId) return
    const target = elements.find((el) => el.id === selectedId)
    if (!target) return
    snapshot()
    const bounds = getBounds(target)
    const center = getBoundsCenter(bounds)
    const canvasCenter = { x: canvasSize.width / 2, y: canvasSize.height / 2 }
    const safeWidth = Math.max(1, bounds.width)
    const safeHeight = Math.max(1, bounds.height)
    const scale = Math.min(
      1,
      (canvasSize.width * 0.8) / safeWidth,
      (canvasSize.height * 0.8) / safeHeight,
    )
    const scaled = scaleElement(target, scale, scale, center)
    const scaledBounds = getBounds(scaled)
    const scaledCenter = getBoundsCenter(scaledBounds)
    const dx = canvasCenter.x - scaledCenter.x
    const dy = canvasCenter.y - scaledCenter.y
    setElements((prev) =>
      prev.map((el) => (el.id === selectedId ? translateElement(scaled, dx, dy) : el)),
    )
  }, [canvasSize.height, canvasSize.width, elements, selectedId, setElements, snapshot])

  const moveLayerToFront = useCallback(() => {
    if (!selectedId || elements.at(-1)?.id === selectedId) return
    snapshot()
    moveLayerToIndex(selectedId, elements.length - 1)
  }, [elements, moveLayerToIndex, selectedId, snapshot])

  const moveLayerToBack = useCallback(() => {
    if (!selectedId || elements[0]?.id === selectedId) return
    snapshot()
    moveLayerToIndex(selectedId, 0)
  }, [elements, moveLayerToIndex, selectedId, snapshot])

  const pasteLayers = useCallback(
    (layers: EditorElement[]) => {
      snapshot()
      const copies = layers.map((layer) => ({
        ...translateElement(layer, 10, 10),
        id: crypto.randomUUID(),
      }))
      setElements((previous) => [...previous, ...copies])
      setSelectedIds(copies.map((layer) => layer.id))
      setActiveTool('selection')
    },
    [setActiveTool, setElements, setSelectedIds, snapshot],
  )

  const duplicateLayer = useCallback(
    (layerId: string) => {
      const el = elements.find((e) => e.id === layerId)
      if (!el) return
      pasteLayers([el])
    },
    [elements, pasteLayers],
  )

  const moveLayerUp = useCallback(
    (layerId: string) => {
      const index = elements.findIndex((e) => e.id === layerId)
      if (index === -1 || index === elements.length - 1) return
      snapshot()
      moveLayerToIndex(layerId, index + 1)
    },
    [elements, moveLayerToIndex, snapshot],
  )

  const moveLayerDown = useCallback(
    (layerId: string) => {
      const index = elements.findIndex((e) => e.id === layerId)
      if (index === -1 || index === 0) return
      snapshot()
      moveLayerToIndex(layerId, index - 1)
    },
    [elements, moveLayerToIndex, snapshot],
  )

  const toggleLayerLock = useCallback(
    (layerId: string) => {
      snapshot()
      setElements((prev) =>
        prev.map((el) => (el.id === layerId ? { ...el, locked: !el.locked } : el)),
      )
    },
    [setElements, snapshot],
  )

  const deleteLayer = useCallback(
    (layerId: string) => {
      const el = elements.find((e) => e.id === layerId)
      if (!el || el.locked) return
      snapshot()
      setElements((prev) => prev.filter((e) => e.id !== layerId))
      if (selectedId === layerId) setSelectedId(null)
    },
    [elements, snapshot, setElements, selectedId, setSelectedId],
  )

  const commitLayerTransforms = (changed: EditorElement[]) => {
    const layers = new Map(changed.map((el) => [el.id, el]))
    snapshot()
    setElements((prev) => prev.map((el) => layers.get(el.id) ?? el))
  }

  const commitText = (id: string, value: string) => {
    const original = elements.find((el) => el.id === id)
    if (original?.type !== 'text' || original.text === value) return
    snapshot()
    if (value.trim())
      setElements((prev) =>
        prev.map((el) => (el.id === id && el.type === 'text' ? { ...el, text: value } : el)),
      )
    else {
      setElements((prev) => prev.filter((el) => el.id !== id))
      setSelectedId(null)
    }
  }

  return {
    updateSelectedText,
    updateSelectedShape,
    updateSelectedImage,
    updateImageById,
    commitLayerTransforms,
    commitText,
    deleteSelectedElement,
    resetSelectedLayer,
    moveLayerToIndex,
    moveLayerToFront,
    moveLayerToBack,
    pasteLayers,
    duplicateLayer,
    moveLayerUp,
    moveLayerDown,
    toggleLayerLock,
    deleteLayer,
  }
}
export type LayerCommands = ReturnType<typeof useLayerCommands>
