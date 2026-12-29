import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { graceArea, inPolygon } from '@opengencanvas/ui/components/ui/beui/tooltip/grace'
import { useOnOpen } from '@opengencanvas/ui/hooks/beui/use-on-open'

const panelWidth = 240
const gutter = 4
const edge = 12

export function useChatModelPreview(open: boolean) {
  const [previewId, setPreviewId] = useState<string>()
  useOnOpen(open, () => setPreviewId(undefined))
  const menu = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [side, setSide] = useState<'left' | 'right' | 'inline'>('left')

  const lastPoint = useRef<{ x: number; y: number }>(undefined)
  const hoverTimer = useRef<number>(undefined)
  function cancelHover() {
    window.clearTimeout(hoverTimer.current)
  }
  function previewRow(id?: string) {
    cancelHover()
    lastPoint.current = undefined
    setPreviewId(id)
  }
  function hoverRow(event: PointerEvent<HTMLButtonElement>, id: string) {
    if (event.pointerType === 'touch' || side === 'inline' || event.buttons) return
    cancelHover()
    const point = { x: event.clientX, y: event.clientY }
    const from = lastPoint.current
    lastPoint.current = point
    if (id === previewId) return
    // Delay switching only while crossing a row on the way to the open slider.
    if (
      panel.current &&
      from &&
      (side === 'left' ? point.x < from.x : point.x > from.x) &&
      inPolygon(point, graceArea(from, panel.current.getBoundingClientRect()))
    ) {
      hoverTimer.current = window.setTimeout(() => previewRow(id), 400)
    } else setPreviewId(id)
  }

  useLayoutEffect(() => {
    const container = menu.current
    const scroller = list.current
    if (!open || !container || !scroller) return
    const measure = () => {
      const box = container.getBoundingClientRect()
      const space = panelWidth + gutter + edge
      const next =
        box.left >= space ? 'left' : window.innerWidth - box.right >= space ? 'right' : 'inline'
      setSide(next)
      const detail = panel.current
      const row = scroller.querySelector<HTMLElement>('[data-preview]')
      if (!detail || !row || next === 'inline') return
      const anchor = row.getBoundingClientRect()
      const center = Math.max(box.top, Math.min(anchor.top + anchor.height / 2, box.bottom))
      const top = Math.min(
        center - detail.offsetHeight / 2,
        window.innerHeight - edge - detail.offsetHeight,
      )
      detail.style.top = `${Math.round(Math.max(edge, top) - box.top - container.clientTop)}px`
    }
    const observer = new ResizeObserver(measure)
    observer.observe(container)
    if (panel.current) observer.observe(panel.current)
    // Radix resolves collisions after mounting the portalled menu.
    const frame = requestAnimationFrame(measure)
    measure()
    window.addEventListener('resize', measure)
    scroller.addEventListener('scroll', measure)
    return () => {
      cancelHover()
      observer.disconnect()
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', measure)
      scroller.removeEventListener('scroll', measure)
    }
  }, [open, previewId])

  return { menu, list, panel, side, previewId, previewRow, hoverRow, cancelHover }
}
