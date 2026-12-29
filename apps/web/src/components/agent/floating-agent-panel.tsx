import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { motion, useDragControls, useMotionValue } from 'motion/react'
import { Minus } from 'lucide-react'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import {
  clampPanelPosition,
  initialPanelPosition,
  panelWidthLimits,
  resizePanelFromLeft,
} from './panel-position'
import { cn } from '@opengencanvas/ui/lib/utils'

// Shared canvas Agent window: preserve content while minimized, including drafts and streams.
export function FloatingAgentPanel({
  open,
  onClose,
  id,
  label,
  container,
  layerClassName,
  dockToBottom = false,
  focusOnOpen = true,
  resizable = false,
  children,
}: {
  open: boolean
  onClose: () => void
  id: string
  label: string
  container?: HTMLElement | null
  layerClassName?: string
  dockToBottom?: boolean
  focusOnOpen?: boolean
  resizable?: boolean
  children: ReactNode
}) {
  const helpId = useId()
  const [ready, setReady] = useState(false)
  const [portalReady, setPortalReady] = useState(false)
  useEffect(() => setPortalReady(true), [])
  const bounds = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const positioned = useRef(false)
  const drag = useDragControls()
  const x = useMotionValue(0)
  const y = useMotionValue(0)
  const width = useMotionValue<number | string>('')
  const [resizeRange, setResizeRange] = useState({ width: 0, min: 0, max: 0 })
  const [dragLimits, setDragLimits] = useState({ left: 0, top: 0, right: 0, bottom: 0 })
  const getBounds = useCallback(
    () => ({
      width: bounds.current?.clientWidth ?? 0,
      height: bounds.current?.clientHeight ?? 0,
      panelWidth: panel.current?.offsetWidth ?? 0,
      panelHeight: panel.current?.offsetHeight ?? 0,
    }),
    [],
  )
  const getInitialPosition = useCallback(
    (size: ReturnType<typeof getBounds>) => {
      if (!dockToBottom || !bounds.current || !panel.current) return initialPanelPosition(size)
      const offset = getComputedStyle(bounds.current).getPropertyValue('--agent-dock-offset')
      let clearance = Number.parseFloat(offset) || 0
      const { right, bottom } = bounds.current.getBoundingClientRect()
      const left = right - size.panelWidth
      for (const toolbar of document.querySelectorAll('[data-canvas-agent-dock-obstacle]')) {
        const rect = toolbar.getBoundingClientRect()
        if (rect.width && rect.right + 8 > left && rect.left < right) {
          clearance = Math.max(clearance, bottom - rect.top + 8)
        }
      }
      const dockOffset = `${clearance}px`
      if (panel.current.style.getPropertyValue('--agent-dock-offset') !== dockOffset) {
        panel.current.style.setProperty('--agent-dock-offset', dockOffset)
        size = { ...size, panelHeight: panel.current.offsetHeight }
      }
      return initialPanelPosition(size, clearance)
    },
    [dockToBottom],
  )
  const updateResizeRange = useCallback(
    (panelWidth: number, right: number) => {
      if (!resizable) return
      const { min, max } = panelWidthLimits(right)
      setResizeRange((current) =>
        current.width === panelWidth && current.min === min && current.max === max
          ? current
          : { width: panelWidth, min, max },
      )
    },
    [resizable],
  )
  const readResizeEdge = () => {
    const size = getBounds()
    const preferred = width.get()
    const panelWidth =
      typeof preferred === 'number' ? Math.min(preferred, size.width) : size.panelWidth
    return { width: panelWidth, right: x.get() + panelWidth }
  }
  const syncResizeEdge = () => {
    const edge = readResizeEdge()
    updateResizeRange(edge.width, edge.right)
  }
  const resize = (requestedWidth: number, right: number) => {
    const next = resizePanelFromLeft(requestedWidth, Math.min(right, getBounds().width))
    x.set(next.x)
    width.set(next.width)
  }
  useEffect(() => {
    if (!bounds.current || !panel.current) return
    const sync = () => {
      const size = getBounds()
      // Ignore transient zero measurements while the portal mounts.
      if (!size.width || !size.panelWidth) return
      const position = positioned.current
        ? clampPanelPosition({ x: x.get(), y: y.get() }, size)
        : getInitialPosition(size)
      x.set(position.x)
      y.set(position.y)
      if (resizable) {
        // Ref constraints would make Motion rescale the position as the panel's width changes.
        const right = Math.max(0, size.width - size.panelWidth)
        const bottom = Math.max(0, size.height - (panel.current?.offsetHeight ?? size.panelHeight))
        setDragLimits((current) =>
          current.right === right && current.bottom === bottom
            ? current
            : { left: 0, top: 0, right, bottom },
        )
      }
      updateResizeRange(size.panelWidth, position.x + size.panelWidth)
      if (!dockToBottom) positioned.current = true
      setReady(true)
    }
    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(bounds.current)
    observer.observe(panel.current)
    return () => observer.disconnect()
  }, [
    portalReady,
    container,
    dockToBottom,
    resizable,
    getBounds,
    getInitialPosition,
    updateResizeRange,
    x,
    y,
  ])
  useEffect(() => {
    if (open && ready && focusOnOpen) panel.current?.focus({ preventScroll: true })
  }, [open, ready, focusOnOpen])
  const moveByKeyboard = (event: KeyboardEvent<HTMLDivElement>) => {
    const distance = event.shiftKey ? 32 : 8
    const delta: Record<string, { x: number; y: number }> = {
      ArrowLeft: { x: -distance, y: 0 },
      ArrowRight: { x: distance, y: 0 },
      ArrowUp: { x: 0, y: -distance },
      ArrowDown: { x: 0, y: distance },
    }
    if (!delta[event.key] && event.key !== 'Home') return
    event.preventDefault()
    positioned.current = !dockToBottom || event.key !== 'Home'
    const size = getBounds()
    const next =
      event.key === 'Home'
        ? getInitialPosition(size)
        : clampPanelPosition(
            { x: x.get() + delta[event.key].x, y: y.get() + delta[event.key].y },
            size,
          )
    x.set(next.x)
    y.set(next.y)
    updateResizeRange(size.panelWidth, next.x + size.panelWidth)
  }
  if (!portalReady) return null
  return createPortal(
    <div
      ref={bounds}
      inert={!open}
      aria-hidden={!open}
      className={cn(
        'pointer-events-none inset-3 z-[78]',
        container ? 'absolute' : 'fixed',
        // Leave room for the left and center canvas toolbars when they intersect the dock.
        dockToBottom &&
          '[--agent-dock-offset:116px] sm:[--agent-dock-offset:60px] xl:[--agent-dock-offset:0px]',
        layerClassName,
        !open && 'invisible',
      )}
    >
      <motion.div
        ref={panel}
        id={id}
        role="dialog"
        aria-label={label}
        aria-modal={false}
        tabIndex={0}
        aria-describedby={helpId}
        data-agent-panel
        data-canvas-controls
        drag
        dragListener={false}
        dragControls={drag}
        dragConstraints={resizable ? dragLimits : bounds}
        dragMomentum={false}
        dragElastic={0}
        onDragStart={() => {
          positioned.current = true
        }}
        onDragEnd={resizable ? syncResizeEdge : undefined}
        style={{
          x,
          y,
          width: resizable ? width : undefined,
          visibility: open && ready ? 'visible' : 'hidden',
        }}
        className={cn(
          'pointer-events-auto absolute top-0 left-0 flex h-[min(680px,calc(100dvh-112px))] w-[min(460px,calc(100vw-24px))] touch-pan-y flex-col overflow-hidden rounded-[var(--radius-dialog)] border border-border bg-panel/95 text-sm text-foreground shadow-panel backdrop-blur-xl outline-none',
          'focus-visible:[&_[data-ogc-panel-grip]]:bg-accent',
          // Clear the canvas header when space allows, while keeping the composer usable.
          dockToBottom && 'max-xl:max-h-[max(248px,calc(100%-var(--agent-dock-offset)-48px))]',
          resizable &&
            'max-w-full overflow-visible has-[[role=separator]:focus-visible]:border-l-border-strong',
        )}
        onPointerDown={(event) => {
          // Radix needs native pointer events to reach document for outside dismissal.
          // The portaled panel is outside the Flow pane and opts out of canvas controls.
          if (event.button !== 0 || event.defaultPrevented) return
          const target = event.target
          // Portaled menus bubble through React, but are not panel drag surfaces.
          if (!(target instanceof Element) || !event.currentTarget.contains(target)) return
          if (!target.closest('[data-ogc-panel-grip]')) return
          if (
            target.closest(
              'button, a, input, textarea, select, label, summary, [contenteditable], ' +
                '[role="button"], [role="textbox"], [role="checkbox"], [role="combobox"], ' +
                '[role="slider"], [role="switch"], [role="tab"], [role="menuitem"], ' +
                '[data-reference-sortable], .nodrag',
            )
          )
            return
          event.preventDefault()
          drag.start(event)
        }}
        onPointerMove={(event) => event.stopPropagation()}
        onWheel={(event) => event.stopPropagation()}
        onPaste={(event) => event.stopPropagation()}
        onDragOver={(event) => {
          event.preventDefault()
          event.stopPropagation()
        }}
        onDrop={(event) => {
          event.preventDefault()
          event.stopPropagation()
        }}
        onKeyDown={(event) => {
          // dnd-kit's keyboard sensor listens on document. These controls
          // already opt out of canvas shortcuts via data-canvas-controls.
          if (event.target instanceof Element && event.target.closest('[data-reference-sortable]'))
            return
          event.stopPropagation()
          if (event.target === event.currentTarget && !event.defaultPrevented) moveByKeyboard(event)
          if (event.key === 'Escape' && !event.nativeEvent.isComposing && !event.defaultPrevented) {
            event.preventDefault()
            onClose()
          }
        }}
      >
        <span id={helpId} className="sr-only">
          方向键移动面板，Shift 加速，Home 复位
        </span>
        {resizable && (
          <AgentPanelResizeEdge
            panelId={id}
            range={resizeRange}
            readEdge={readResizeEdge}
            onFocus={syncResizeEdge}
            onResize={resize}
          />
        )}
        {resizable ? (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[inherit]">
            {children}
          </div>
        ) : (
          children
        )}
      </motion.div>
    </div>,
    container ?? document.body,
  )
}

function AgentPanelResizeEdge({
  panelId,
  range,
  readEdge,
  onFocus,
  onResize,
}: {
  panelId: string
  range: { width: number; min: number; max: number }
  readEdge: () => { width: number; right: number }
  onFocus: () => void
  onResize: (width: number, right: number) => void
}) {
  const gesture = useRef<{ id: number; clientX: number; width: number; right: number } | null>(null)
  const disabled = range.min === range.max
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const start = gesture.current
    if (!start || start.id !== event.pointerId) return
    if (event.clientX === start.clientX && readEdge().width === start.width) return
    onResize(start.width + start.clientX - event.clientX, start.right)
  }
  const end = (event: PointerEvent<HTMLDivElement>) => {
    if (gesture.current?.id === event.pointerId) gesture.current = null
  }
  return (
    <div
      role="separator"
      aria-label="调整 Agent 面板宽度，使用左右方向键"
      aria-controls={panelId}
      aria-orientation="vertical"
      aria-valuemin={range.min}
      aria-valuemax={range.max}
      aria-valuenow={range.width}
      aria-valuetext={`${range.width} 像素`}
      aria-disabled={disabled || undefined}
      tabIndex={disabled ? -1 : 0}
      className={cn(
        'absolute inset-y-4 -left-1 z-10 w-3 cursor-ew-resize touch-none outline-none select-none pointer-coarse:w-4',
        disabled && 'pointer-events-none',
      )}
      onFocus={onFocus}
      onPointerDown={(event) => {
        if (disabled || event.button !== 0 || gesture.current) return
        const edge = readEdge()
        event.currentTarget.setPointerCapture(event.pointerId)
        event.currentTarget.focus({ preventScroll: true })
        gesture.current = { ...edge, id: event.pointerId, clientX: event.clientX }
      }}
      onPointerMove={move}
      onPointerUp={(event) => {
        move(event)
        end(event)
      }}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onKeyDown={(event) => {
        if (disabled || gesture.current) return
        const edge = readEdge()
        const step = event.shiftKey ? 32 : 8
        const { min, max } = panelWidthLimits(edge.right)
        const sizes: Record<string, number> = {
          ArrowLeft: edge.width + step,
          ArrowRight: edge.width - step,
          Home: min,
          End: max,
        }
        if (sizes[event.key] === undefined) return
        event.preventDefault()
        onResize(sizes[event.key], edge.right)
      }}
    />
  )
}

export function FloatingAgentHeader({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <header
      data-ogc-panel-grip
      className="flex min-h-12 shrink-0 touch-none items-center justify-between gap-2 px-4 py-2"
    >
      <span className="min-w-0 truncate font-medium">{title}</span>
      <IconButton aria-label="收起 Agent" onClick={onClose}>
        <Minus />
      </IconButton>
    </header>
  )
}
