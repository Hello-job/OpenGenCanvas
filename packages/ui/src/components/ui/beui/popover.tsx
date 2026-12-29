import * as Primitive from '@radix-ui/react-popover'
import {
  animate,
  useMotionValue,
  useMotionValueEvent,
  useReducedMotion,
  motion,
} from 'motion/react'
import {
  createContext,
  useContext,
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  forwardRef,
  type ComponentProps,
} from 'react'
import { useMenuSurface } from '@opengencanvas/ui/hooks/beui/use-menu-surface'
import { EASE_OUT } from '@opengencanvas/ui/lib/beui/ease'
import { cn } from '@opengencanvas/ui/lib/utils'

// Same Beui Select reveal, with Radix preserving nested overlays, focus, dismissal and collisions.
const OpenContext = createContext(false)
export function Root({
  open: controlled,
  defaultOpen = false,
  onOpenChange,
  children,
  ...props
}: ComponentProps<typeof Primitive.Root>) {
  const [internal, setInternal] = useState(defaultOpen)
  const open = controlled ?? internal
  return (
    <OpenContext.Provider value={open}>
      <Primitive.Root
        {...props}
        open={open}
        onOpenChange={(next) => {
          if (controlled === undefined) setInternal(next)
          onOpenChange?.(next)
        }}
      >
        {children}
      </Primitive.Root>
    </OpenContext.Provider>
  )
}
export const Trigger = Primitive.Trigger
export const Anchor = Primitive.Anchor
export const Arrow = Primitive.Arrow
export function Portal(props: ComponentProps<typeof Primitive.Portal>) {
  return <Primitive.Portal {...props} forceMount />
}
export const Content = forwardRef<
  HTMLDivElement,
  ComponentProps<typeof Primitive.Content> & { cornerRadius?: number | 'menu' }
>(function Content(
  { children, className, side = 'bottom', cornerRadius = 24, onKeyDown, ...props },
  forwardedRef,
) {
  const open = useContext(OpenContext)
  const reduce = useReducedMotion() ?? false
  const progress = useMotionValue(0)
  const ref = useRef<HTMLDivElement | null>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [actualSide, setActualSide] = useState(side)
  const [exiting, setExiting] = useState(false)
  const [wasOpen, setWasOpen] = useState(open)
  if (wasOpen !== open) {
    setWasOpen(open)
    if (!open) setExiting(true)
  }
  const present = open || exiting
  useMotionValueEvent(progress, 'animationComplete', () => {
    if (progress.get() === 0) setExiting(false)
  })
  useEffect(() => {
    const animation = animate(
      progress,
      open ? 1 : 0,
      reduce
        ? { duration: 0.12 }
        : open
          ? { type: 'spring', visualDuration: 0.2, bounce: 0.12 }
          : { duration: 0.2, ease: EASE_OUT },
    )
    return () => animation.stop()
  }, [open, progress, reduce])
  useLayoutEffect(() => {
    const node = ref.current
    if (!node || !present) return
    const measure = () => {
      setSize((current) =>
        current.width === node.offsetWidth && current.height === node.offsetHeight
          ? current
          : { width: node.offsetWidth, height: node.offsetHeight },
      )
      setActualSide((node.dataset.side as typeof side) ?? side)
    }
    const resize = new ResizeObserver(measure)
    const placement = new MutationObserver(measure)
    resize.observe(node)
    placement.observe(node, { attributes: true, attributeFilter: ['data-side'] })
    measure()
    return () => {
      resize.disconnect()
      placement.disconnect()
    }
  }, [present, side])
  const surface = useMenuSurface(
    progress,
    reduce,
    actualSide,
    size.width,
    size.height,
    cornerRadius,
  )
  if (!present) return null
  return (
    <Primitive.Content
      {...props}
      side={side}
      forceMount
      asChild
      onKeyDown={(event) => {
        onKeyDown?.(event)
        // Keep Escape available to Radix's nested dismissal; canvas shortcuts must not see other keys.
        if (event.key !== 'Escape') event.stopPropagation()
      }}
    >
      <motion.div
        layoutRoot
        // DOM is portaled to body; do not inherit the draggable Agent's projection tree.
        data-framer-portal-id="popover"
        ref={(node) => {
          ref.current = node
          if (typeof forwardedRef === 'function') forwardedRef(node)
          else if (forwardedRef) forwardedRef.current = node
        }}
        data-canvas-controls
        aria-hidden={!open}
        inert={!open}
        className={cn(
          'nodrag nowheel text-sm font-normal',
          cornerRadius === 'menu' && 'rounded-[var(--radius-menu)]',
          className,
        )}
        style={{ ...surface, pointerEvents: open ? 'auto' : 'none' }}
      >
        {children}
      </motion.div>
    </Primitive.Content>
  )
})
