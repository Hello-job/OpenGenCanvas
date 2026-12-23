import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { EditorHistoryEntry, PenDraft } from './types'

type HistoryEntry = EditorHistoryEntry | { penDraft: PenDraft | null }

export function useImageEditorHistory({
  elements,
  canvasSize,
  aspect,
  background,
  penDraft,
  restoreDocument,
  restorePenDraft,
}: EditorHistoryEntry & {
  penDraft: PenDraft | null
  restoreDocument: (entry: EditorHistoryEntry) => void
  restorePenDraft: (draft: PenDraft | null) => void
}) {
  const [{ past, future }, setHistory] = useState<{
    past: HistoryEntry[]
    future: HistoryEntry[]
  }>({ past: [], future: [] })
  const documentRef = useRef({ elements, canvasSize, aspect, background })
  const propertyDrag = useRef<{ pointerId: number; recorded: boolean } | null>(null)

  useLayoutEffect(() => {
    // 上传完成时也读取最新文档，避免撤销导入时丢掉等待期间的编辑。
    documentRef.current = { elements, canvasSize, aspect, background }
  }, [elements, canvasSize, aspect, background])

  const record = useCallback((entry: HistoryEntry) => {
    setHistory(({ past }) => ({ past: [...past, entry], future: [] }))
  }, [])
  const snapshot = useCallback(() => record(documentRef.current), [record])
  const snapshotPenDraft = useCallback(() => record({ penDraft }), [record, penDraft])
  const discardPenHistory = useCallback(() => {
    setHistory((history) => {
      const past = history.past.filter((entry) => !('penDraft' in entry))
      const future = history.future.filter((entry) => !('penDraft' in entry))
      if (past.length === history.past.length && future.length === history.future.length) {
        return history
      }
      return { past, future }
    })
  }, [])

  const beginPropertyDrag = (pointerId: number) => {
    propertyDrag.current = { pointerId, recorded: false }
  }
  const snapshotPropertyChange = useCallback(() => {
    const drag = propertyDrag.current
    if (drag?.recorded) return
    if (drag) drag.recorded = true
    snapshot()
  }, [snapshot])

  useEffect(() => {
    const endPropertyDrag = (event: PointerEvent) => {
      if (propertyDrag.current?.pointerId === event.pointerId) {
        propertyDrag.current = null
      }
    }
    window.addEventListener('pointerup', endPropertyDrag, true)
    window.addEventListener('pointercancel', endPropertyDrag, true)
    return () => {
      window.removeEventListener('pointerup', endPropertyDrag, true)
      window.removeEventListener('pointercancel', endPropertyDrag, true)
      propertyDrag.current = null
    }
  }, [])

  const restore = useCallback(
    (entry: HistoryEntry) => {
      if ('penDraft' in entry) {
        restorePenDraft(entry.penDraft)
      } else {
        restoreDocument(entry)
      }
    },
    [restoreDocument, restorePenDraft],
  )
  const undo = useCallback(() => {
    const previous = past.at(-1)
    if (!previous) return
    const current = 'penDraft' in previous ? { penDraft } : documentRef.current
    setHistory({ past: past.slice(0, -1), future: [...future, current] })
    restore(previous)
  }, [future, past, penDraft, restore])
  const redo = useCallback(() => {
    const next = future.at(-1)
    if (!next) return
    const current = 'penDraft' in next ? { penDraft } : documentRef.current
    setHistory({ past: [...past, current], future: future.slice(0, -1) })
    restore(next)
  }, [future, past, penDraft, restore])

  return {
    canUndo: past.length > 0,
    canRedo: future.length > 0,
    beginPropertyDrag,
    discardPenHistory,
    snapshot,
    snapshotPenDraft,
    snapshotPropertyChange,
    undo,
    redo,
  }
}
