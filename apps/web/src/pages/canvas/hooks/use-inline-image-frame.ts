import { useLayoutEffect, useState } from 'react'
import { useStore } from '@xyflow/react'
import { useShallow } from 'zustand/react/shallow'
import { fitRectToAspectRatio } from '@/pages/canvas/editor/image/crop/geometry'

// Track the actual media bounds, including grouped nodes, pan, zoom and resize.
export function useInlineImageFrame(nodeId: string, ratio: number) {
  const geometry = useStore(
    useShallow((state) => {
      const node = state.nodeLookup.get(nodeId)
      return [
        ...state.transform,
        node?.internals.positionAbsolute.x,
        node?.internals.positionAbsolute.y,
        node?.measured.width,
        node?.measured.height,
      ]
    }),
  )
  const [frame, setFrame] = useState<{
    left: number
    top: number
    width: number
    height: number
  } | null>(null)
  useLayoutEffect(() => {
    const node = document.querySelector<HTMLElement>(
      `.react-flow__node[data-id="${CSS.escape(nodeId)}"]`,
    )
    const media = node?.querySelector<HTMLElement>("[data-canvas-selection-body='primary']")
    if (!media) {
      setFrame(null)
      return
    }
    const update = () => {
      const rect = media.getBoundingClientRect()
      setFrame(fitRectToAspectRatio(rect, ratio))
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(media)
    window.addEventListener('resize', update)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', update)
    }
  }, [nodeId, ratio, geometry])
  return frame
}
