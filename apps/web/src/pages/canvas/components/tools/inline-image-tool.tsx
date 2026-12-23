import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

const nestedOverlay = (target: EventTarget | null) =>
  target instanceof Element &&
  !!target.closest('[role="dialog"], [role="alertdialog"], [role="listbox"], [role="menu"]')

// A non-modal editing region: the canvas stays visible and can still pan and zoom.
export function InlineImageTool({
  label,
  busy,
  onClose,
  restoreFocus,
  children,
  onKeyDown,
  canEscape = () => true,
  documentPointerEnd = false,
}: {
  label: string
  busy: boolean
  onClose: () => void
  restoreFocus: () => void
  children: ReactNode
  onKeyDown?: React.KeyboardEventHandler<HTMLElement>
  canEscape?: () => boolean
  documentPointerEnd?: boolean
}) {
  const region = useRef<HTMLElement>(null)
  const latest = useRef({ busy, onClose, restoreFocus, canEscape })
  useLayoutEffect(() => {
    latest.current = { busy, onClose, restoreFocus, canEscape }
  })
  useEffect(() => {
    let focused = false
    const focus = () => {
      const first = region.current?.querySelector<HTMLElement>('button:not(:disabled), textarea')
      if (!focused && first) {
        first.focus({ preventScroll: true })
        focused = true
      }
    }
    const observer = new MutationObserver(focus)
    if (region.current) observer.observe(region.current, { childList: true, subtree: true })
    focus()
    // React Flow may prevent Escape in capture phase. Nested overlays own their Escape;
    // otherwise the inline tool still needs to close, even when Flow consumed its shortcut.
    const escape = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        !nestedOverlay(event.target) &&
        !latest.current.busy &&
        latest.current.canEscape()
      ) {
        event.preventDefault()
        latest.current.onClose()
      }
    }
    window.addEventListener('keydown', escape)
    return () => {
      observer.disconnect()
      window.removeEventListener('keydown', escape)
      // Selection changes already move focus to the canvas or another node.
      if (document.activeElement === document.body) latest.current.restoreFocus()
    }
  }, [])
  return createPortal(
    // The region contains independently focusable tools; contain their keys so canvas shortcuts do not run.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <section
      ref={region}
      role="group"
      aria-label={label}
      data-canvas-controls
      className="pointer-events-none fixed inset-0 z-[80] text-sm text-foreground [&_canvas]:outline-none"
      onPointerDown={(event) => event.stopPropagation()}
      onPointerUp={documentPointerEnd ? undefined : (event) => event.stopPropagation()}
      onPointerCancel={documentPointerEnd ? undefined : (event) => event.stopPropagation()}
      onKeyDown={(event) => {
        onKeyDown?.(event)
        if (event.key === 'Escape' && !nestedOverlay(event.target) && !busy && canEscape()) {
          event.preventDefault()
          onClose()
        }
        event.stopPropagation()
      }}
    >
      {children}
    </section>,
    document.body,
  )
}
