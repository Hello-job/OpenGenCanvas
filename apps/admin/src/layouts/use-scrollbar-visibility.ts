import { useEffect } from 'react'

const scrollContainers = '.overflow-auto, .overflow-x-auto, .overflow-y-auto, textarea'

// A table can scroll horizontally inside a vertical page. Skip wrappers whose
// contents fit so moving across a normal table still shows the page thumb.
function scrollRegion(target: EventTarget | null) {
  let region = target instanceof Element ? target.closest<HTMLElement>(scrollContainers) : null
  while (region) {
    if (region.scrollHeight > region.clientHeight || region.scrollWidth > region.clientWidth)
      return region
    region = region.parentElement?.closest<HTMLElement>(scrollContainers) ?? null
  }
  return null
}

export function useScrollbarVisibility() {
  useEffect(() => {
    let hovered: HTMLElement | null = null
    let active: HTMLElement | null = null
    let idle: number | undefined

    function show(region: HTMLElement | null) {
      if (active === region) return
      active?.removeAttribute('data-admin-scrollbar')
      active = region
      active?.setAttribute('data-admin-scrollbar', '')
    }

    function onPointerOver(event: PointerEvent) {
      hovered = event.pointerType === 'touch' ? null : scrollRegion(event.target)
      show(hovered)
    }
    function onPointerOut(event: PointerEvent) {
      if (!event.relatedTarget) {
        hovered = null
        show(null)
      }
    }
    function onScroll(event: Event) {
      if (!(event.target instanceof HTMLElement) || !event.target.matches(scrollContainers)) return
      // Keyboard, touch and wheel scrolling can move a different region.
      show(event.target)
      window.clearTimeout(idle)
      if (active !== hovered) idle = window.setTimeout(() => show(hovered), 650)
    }

    // Menus and dialogs are portaled outside the admin shell.
    document.addEventListener('pointerover', onPointerOver, true)
    document.addEventListener('pointerout', onPointerOut, true)
    document.addEventListener('scroll', onScroll, true)
    return () => {
      document.removeEventListener('pointerover', onPointerOver, true)
      document.removeEventListener('pointerout', onPointerOut, true)
      document.removeEventListener('scroll', onScroll, true)
      window.clearTimeout(idle)
      show(null)
    }
  }, [])
}
