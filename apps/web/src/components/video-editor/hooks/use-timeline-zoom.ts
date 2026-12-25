import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'

// 40% 对应十秒铺满视口，每增加十格放大一倍。
export function timelineScale(width: number, percent: number) {
  return (width / 10) * 2 ** ((Math.max(0, Math.min(100, percent)) - 40) / 10)
}
export function timelinePercent(width: number, scale: number) {
  return Math.max(0, Math.min(100, 40 + 10 * Math.log2((scale * 10) / width)))
}

function scrollTimeline(element: HTMLElement, left: number) {
  element.scrollLeft = left
}

export function useTimelineZoom(
  scroller: RefObject<HTMLElement | null>,
  width: number,
  scale: number,
  time: number,
  onZoom: (value: number) => void,
) {
  const previousScale = useRef(scale)
  const pending = useRef<{ scale: number; left: number } | null>(null)
  useLayoutEffect(() => {
    const element = scroller.current
    const before = previousScale.current
    previousScale.current = scale
    if (!element || !width) return
    if (scale !== before) {
      // 滚轮以指针为锚，工具栏和键盘缩放以播放头为锚。
      const x = Math.max(0, Math.min(width, time * before - element.scrollLeft))
      scrollTimeline(element, pending.current?.left ?? Math.max(0, time * scale - x))
    }
    pending.current = null
  }, [scroller, width, scale, time])
  useEffect(() => {
    const element = scroller.current
    if (!element || !width) return
    const wheel = (event: WheelEvent) => {
      if (!(event.ctrlKey || event.metaKey) || !event.deltaY) return
      event.preventDefault()
      event.stopPropagation()
      const base = pending.current ?? { scale, left: element.scrollLeft }
      const units = [100, 3, 1][event.deltaMode]
      const factor =
        event.ctrlKey && !event.metaKey && event.deltaMode === 0
          ? Math.exp(-event.deltaY / 300)
          : 1.25 ** Math.max(-1, Math.min(1, -event.deltaY / units))
      const next = Math.min(
        timelineScale(width, 100),
        Math.max(timelineScale(width, 0), base.scale * factor),
      )
      if (next === base.scale) return
      const x = Math.max(
        0,
        Math.min(width, event.clientX - element.getBoundingClientRect().right + width),
      )
      pending.current = {
        scale: next,
        left: Math.max(0, ((base.left + x) * next) / base.scale - x),
      }
      onZoom(next)
    }
    element.addEventListener('wheel', wheel, { passive: false })
    return () => element.removeEventListener('wheel', wheel)
  }, [scroller, width, scale, onZoom])
}
