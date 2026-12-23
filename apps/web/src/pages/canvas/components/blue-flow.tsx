import { useEffect, useRef } from 'react'
import { createFragmentRenderer } from '@/lib/graphics/fragment-renderer'
import fragmentSource from './blue-flow.frag?raw'

// Share a single GPU context across a whole batch of generating nodes.
const textureSize = 640
let painter: ReturnType<typeof createPainter> | undefined

function createPainter() {
  const surface = document.createElement('canvas')
  surface.width = surface.height = textureSize
  const renderer = createFragmentRenderer(surface, fragmentSource)
  const contexts = new Map<HTMLCanvasElement, CanvasRenderingContext2D>()
  const visible = new Set<HTMLCanvasElement>()
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  let frame = 0
  let previous = 0
  let elapsed = 0
  let lost = false

  function paint(now: number) {
    frame = 0
    if (!renderer || lost || document.hidden || !visible.size) return
    if (!previous || now - previous >= 1000 / 30 - 1) {
      if (previous) elapsed += (now - previous) / 1000
      previous = now
      let lastWidth = 0
      let lastHeight = 0
      for (const canvas of visible) {
        const { width, height } = canvas
        if (width !== lastWidth || height !== lastHeight) {
          renderer.viewport(width, height)
          renderer.draw(motion.matches ? 0 : elapsed)
          lastWidth = width
          lastHeight = height
        }
        // WebGL's viewport starts at the bottom left. drawImage starts at the top left.
        contexts
          .get(canvas)
          ?.drawImage(surface, 0, textureSize - height, width, height, 0, 0, width, height)
      }
    }
    if (!motion.matches) frame = requestAnimationFrame(paint)
  }

  function refresh() {
    cancelAnimationFrame(frame)
    previous = 0
    if (renderer && !lost && visible.size && !document.hidden) frame = requestAnimationFrame(paint)
  }

  function contextLost() {
    lost = true
    refresh()
  }

  const visibility = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const canvas = entry.target as HTMLCanvasElement
      if (entry.isIntersecting && contexts.has(canvas)) visible.add(canvas)
      else visible.delete(canvas)
    }
    refresh()
  })
  const size = new ResizeObserver((entries) => {
    for (const { target, contentRect } of entries) {
      const canvas = target as HTMLCanvasElement
      const { width, height } = contentRect
      const scale = Math.min(window.devicePixelRatio || 1, textureSize / Math.max(1, width, height))
      canvas.width = Math.max(1, Math.round(width * scale))
      canvas.height = Math.max(1, Math.round(height * scale))
    }
    refresh()
  })
  document.addEventListener('visibilitychange', refresh)
  motion.addEventListener('change', refresh)
  surface.addEventListener('webglcontextlost', contextLost)
  return {
    attach(canvas: HTMLCanvasElement, context: CanvasRenderingContext2D) {
      contexts.set(canvas, context)
      size.observe(canvas)
      visibility.observe(canvas)
      return () => {
        size.unobserve(canvas)
        visibility.unobserve(canvas)
        contexts.delete(canvas)
        visible.delete(canvas)
        refresh()
        if (contexts.size) return
        size.disconnect()
        visibility.disconnect()
        document.removeEventListener('visibilitychange', refresh)
        motion.removeEventListener('change', refresh)
        surface.removeEventListener('webglcontextlost', contextLost)
        renderer?.dispose()
        painter = undefined
      }
    },
  }
}

export function BlueFlow() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) return
    painter ??= createPainter()
    return painter.attach(canvas, context)
  }, [])
  return (
    <canvas
      ref={ref}
      aria-hidden="true"
      data-slot="blue-flow"
      className="pointer-events-none absolute inset-0 size-full bg-[linear-gradient(120deg,#00b2ff,#040c1c_48%,#2cdff7)]"
    />
  )
}
