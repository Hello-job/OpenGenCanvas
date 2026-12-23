import { useEffect, type RefObject } from 'react'
import { useReactFlow, useStoreApi } from '@xyflow/react'
import { useCanvasEditor } from '@/pages/canvas/components/context'

export function useCanvasCursor(root: RefObject<HTMLElement | null>) {
  const editor = useCanvasEditor()
  const flow = useReactFlow()
  const flowStore = useStoreApi()
  useEffect(() => {
    const element = root.current
    if (!element) return
    let point: { x: number; y: number } | null = null
    const update = () => {
      if (!editor.session.getState().collaboration) return
      editor.cursors.setState({
        position: point ? flow.screenToFlowPosition(point, { snapToGrid: false }) : null,
      })
    }
    const hide = () => {
      point = null
      update()
    }
    const move = (event: PointerEvent) => {
      if (
        event.pointerType === 'touch' ||
        !(event.target instanceof Element) ||
        !event.target.closest('.react-flow')
      ) {
        hide()
        return
      }
      point = { x: event.clientX, y: event.clientY }
      update()
    }
    const visibility = () => {
      if (document.hidden) hide()
    }
    const unsubscribe = flowStore.subscribe((state, old) => {
      if (point && state.transform !== old.transform) update()
    })
    element.addEventListener('pointermove', move, { passive: true })
    element.addEventListener('pointerleave', hide)
    window.addEventListener('blur', hide)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      unsubscribe()
      element.removeEventListener('pointermove', move)
      element.removeEventListener('pointerleave', hide)
      window.removeEventListener('blur', hide)
      document.removeEventListener('visibilitychange', visibility)
      hide()
    }
  }, [editor, flow, flowStore, root])
}
