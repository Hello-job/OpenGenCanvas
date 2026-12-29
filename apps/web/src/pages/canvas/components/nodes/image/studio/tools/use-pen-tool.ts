import { useI18n } from '@/pages/canvas/components/nodes/image/studio/labels'
import { useCallback, useEffect, useState } from 'react'
import type { PenDraft } from '../document/types'
import { useNotifications } from '@opengencanvas/ui/components/ui/toast-provider'
import type { EditorDocument } from '../document/use-editor-document'
import type { DrawingOptions } from './use-drawing-options'

export function usePenTool(doc: EditorDocument, options: DrawingOptions) {
  const toast = useNotifications()
  const { t } = useI18n()
  const { penDraft, setPenDraft, setElements, setSelectedId } = doc
  const { snapshot, snapshotPenDraft, discardPenHistory } = doc.history
  const { activeTool, setActiveTool, strokeRgba, brushWidth } = options

  const [penMousePos, setPenMousePos] = useState<{
    x: number
    y: number
  } | null>(null)

  const [penHoverFirstAnchor, setPenHoverFirstAnchor] = useState(false)

  const commitPenDraft = useCallback(
    (draft: PenDraft) => {
      discardPenHistory()
      if (draft.anchors.length < 2) return
      snapshot()
      const id = crypto.randomUUID()
      setElements((prev) => [...prev, { ...draft, id, type: 'pen', points: [] }])
      setSelectedId(id)
    },
    [discardPenHistory, snapshot, setElements, setSelectedId],
  )

  useEffect(() => {
    if (activeTool === 'pen') return
    if (penDraft) {
      commitPenDraft(penDraft)
      setPenDraft(null)
    } else {
      discardPenHistory()
    }
  }, [activeTool, commitPenDraft, discardPenHistory, penDraft, setPenDraft])

  useEffect(() => {
    setPenDraft((prev) => {
      if (!prev) return prev
      if (prev.stroke === strokeRgba && prev.strokeWidth === brushWidth) return prev
      return { ...prev, stroke: strokeRgba, strokeWidth: brushWidth }
    })
  }, [brushWidth, setPenDraft, strokeRgba])

  function addAnchor(point: { x: number; y: number }) {
    if (penDraft) {
      const hitIndex = penDraft.anchors.findIndex(
        (anchor) => Math.hypot(point.x - anchor.x, point.y - anchor.y) <= 10,
      )
      if (hitIndex !== -1) {
        if (hitIndex === 0 && !penDraft.closed && penDraft.anchors.length > 2) {
          // 闭合路径并提交，然后切换到选择模式
          const closedDraft = { ...penDraft, closed: true }
          commitPenDraft(closedDraft)
          setPenDraft(null)
          setPenMousePos(null)
          setPenHoverFirstAnchor(false)
          setActiveTool('selection')
          toast.info(t('canvas.imageEditor.closedPath'))
        }
        return
      }
    }
    if (!penDraft) {
      snapshotPenDraft()
      const draft = {
        id: `pen-draft-${Date.now()}`,
        anchors: [{ x: point.x, y: point.y, in: null, out: null }],
        closed: false,
        stroke: strokeRgba,
        strokeWidth: brushWidth,
      }
      setPenDraft(draft)
      return
    }
    if (penDraft.closed) {
      return
    }

    snapshotPenDraft()
    setPenDraft((prev) => {
      if (!prev) return prev
      const anchors = prev.anchors.map((anchor) => ({ ...anchor }))
      const newAnchor = {
        x: point.x,
        y: point.y,
        in: null as { x: number; y: number } | null,
        out: null as { x: number; y: number } | null,
      }
      if (anchors.length >= 1) {
        const prevAnchor = anchors[anchors.length - 1]
        const prevPrev = anchors.length >= 2 ? anchors[anchors.length - 2] : null
        const dx = newAnchor.x - prevAnchor.x
        const dy = newAnchor.y - prevAnchor.y
        const dist = Math.hypot(dx, dy) || 1
        const unitX = dx / dist
        const unitY = dy / dist
        const handleLen = Math.min(80, dist / 3)
        let curveSign = 1
        if (prevPrev) {
          const v1x = prevAnchor.x - prevPrev.x
          const v1y = prevAnchor.y - prevPrev.y
          const v2x = newAnchor.x - prevAnchor.x
          const v2y = newAnchor.y - prevAnchor.y
          const cross = v1x * v2y - v1y * v2x
          curveSign = -(Math.sign(cross) || 1)
        }
        const curve = Math.min(40, dist * 0.2) * curveSign
        const normX = -unitY
        const normY = unitX
        prevAnchor.out = {
          x: prevAnchor.x + unitX * handleLen + normX * curve,
          y: prevAnchor.y + unitY * handleLen + normY * curve,
        }
        newAnchor.in = {
          x: newAnchor.x - unitX * handleLen + normX * curve,
          y: newAnchor.y - unitY * handleLen + normY * curve,
        }
      }
      anchors.push(newAnchor)
      return { ...prev, anchors }
    })
  }

  function trackPointer(point: { x: number; y: number }) {
    if (!penDraft?.anchors.length) return
    setPenMousePos(point)
    const first = penDraft.anchors[0]
    setPenHoverFirstAnchor(
      !penDraft.closed &&
        penDraft.anchors.length > 2 &&
        Math.hypot(point.x - first.x, point.y - first.y) <= 10,
    )
  }
  return {
    addAnchor,
    trackPointer,
    commitPenDraft,
    penMousePos,
    penHoverFirstAnchor,
  }
}
export type PenTool = ReturnType<typeof usePenTool>
