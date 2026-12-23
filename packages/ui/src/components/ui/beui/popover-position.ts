'use client'

import { type MutableRefObject, useCallback, useLayoutEffect, useState } from 'react'

export type VirtualAnchor = () => {
  left: number
  top: number
  width: number
  height: number
} | null

export type PortalLayout = {
  trigger: {
    left: number
    top: number
    width: number
    height: number
  }
  content: {
    width: number
    height: number
  }
}

function sameLayout(a: PortalLayout | null, b: PortalLayout) {
  return (
    a?.trigger.left === b.trigger.left &&
    a.trigger.top === b.trigger.top &&
    a.trigger.width === b.trigger.width &&
    a.trigger.height === b.trigger.height &&
    a.content.width === b.content.width &&
    a.content.height === b.content.height
  )
}

/** Measures a trigger and portalled panel in viewport coordinates. */
export function usePopoverPortalPosition<
  TriggerElement extends HTMLElement,
  ContentElement extends HTMLElement,
>(
  triggerRef: MutableRefObject<TriggerElement | null>,
  contentRef: MutableRefObject<ContentElement | null>,
  active: boolean,
  anchor?: VirtualAnchor,
) {
  const [layout, setLayout] = useState<PortalLayout | null>(null)

  const update = useCallback(() => {
    const trigger = triggerRef.current
    const content = contentRef.current
    if (!content) return

    const rect = anchor?.() ?? trigger?.getBoundingClientRect()
    if (!rect) return
    const next: PortalLayout = {
      trigger: {
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
      },
      content: {
        width: content.offsetWidth,
        height: content.offsetHeight,
      },
    }
    setLayout((current) => (sameLayout(current, next) ? current : next))
  }, [anchor, contentRef, triggerRef])

  useLayoutEffect(() => {
    update()
    if (!active) return

    const trigger = triggerRef.current
    const content = contentRef.current
    const observer = new ResizeObserver(update)
    if (trigger) observer.observe(trigger)
    if (content) observer.observe(content)

    // A caret can move with an ancestor transform without resizing. Track it
    // only while its menu is open; ordinary button popovers keep event updates.
    let frame = 0
    if (anchor) {
      const follow = () => {
        update()
        frame = requestAnimationFrame(follow)
      }
      frame = requestAnimationFrame(follow)
    }
    window.addEventListener('scroll', update, true)
    window.addEventListener('resize', update)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      window.removeEventListener('scroll', update, true)
      window.removeEventListener('resize', update)
    }
  }, [active, anchor, contentRef, triggerRef, update])

  return layout
}
