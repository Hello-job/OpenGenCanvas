import { useQuery } from '@tanstack/react-query'
import { canvasPreview } from '@/pages/canvas/editor/preview'
import { loadCanvas } from '@/pages/canvas/services/canvases'
import type { CanvasSummary } from '@/types/canvas'

export function useCanvasPreview(userId: string, canvas: CanvasSummary, visible: boolean) {
  return useQuery({
    queryKey: ['canvas-preview', userId, canvas.id, canvas.revision],
    queryFn: async ({ signal }) => canvasPreview((await loadCanvas(canvas.id, signal)).nodes),
    enabled: visible,
    staleTime: 30_000,
    gcTime: 60_000,
    refetchOnWindowFocus: false,
    retry: false,
  })
}
