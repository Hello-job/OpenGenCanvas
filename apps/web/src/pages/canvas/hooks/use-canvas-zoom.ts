import { useReactFlow } from '@xyflow/react'
import { canvasMaxZoom, canvasMinZoom } from '@/constants/canvas'

export function useCanvasZoom() {
  const flow = useReactFlow()
  const options = () => ({
    duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 150,
  })
  return {
    setZoom: (zoom: number) =>
      flow.zoomTo(Math.min(canvasMaxZoom, Math.max(canvasMinZoom, zoom)), options()),
    zoomIn: () => flow.zoomIn(options()),
    zoomOut: () => flow.zoomOut(options()),
    fitView: () => flow.fitView({ ...options(), padding: 0.2, minZoom: canvasMinZoom, maxZoom: 1 }),
  }
}
