'use client'
// beui.dev/components/motion/select

import * as Popover from '@radix-ui/react-popover'
import { MenuList } from '@openmera/ui/components/ui/beui/menu-list'
import { useMenuSurface } from '@openmera/ui/hooks/beui/use-menu-surface'
import { Check, ChevronDown } from 'lucide-react'
import {
  animate,
  type MotionValue,
  motion,
  useMotionValue,
  useMotionValueEvent,
  useReducedMotion,
  useTransform,
  type Variants,
} from 'motion/react'
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { EASE_OUT } from '@openmera/ui/lib/beui/ease'
import { type ListboxRow, useListbox } from '@openmera/ui/hooks/beui/use-listbox'
import { useDismiss } from '@openmera/ui/hooks/beui/use-dismiss'
import { cn } from '@openmera/ui/lib/utils'

// One progress value drives the surface, gap, corners and chevron. This short
// spring suits the full reveal distance; each reader clamps its small internal
// overshoot, so all visible endpoints settle together. Rows share a short
// reveal so long lists have no late entries.
const UNFOLD_SPRING = {
  type: 'spring',
  visualDuration: 0.2,
  bounce: 0,
} as const
// Exits are faster than entrances: the panel folds back on a short ease.
const UNFOLD_EXIT = { duration: 0.2, ease: EASE_OUT } as const
const RADIUS = 8
// How far the open panel sits from the trigger once it has pulled away.
const GAP = 8
// The surface starts as a thin lip flush against the trigger's edge.

const ITEM_VARIANTS: Variants = {
  // A shared short reveal keeps late rows in long, scrolled lists ready with
  // the surface. Per-index staggering can delay visible rows by over a second.
  hidden: { opacity: 0, y: -4, transition: { duration: 0.08, ease: EASE_OUT } },
  show: { opacity: 1, y: 0, transition: { duration: 0.12, ease: EASE_OUT } },
}

type Placement = 'bottom' | 'top'

interface SelectContextValue {
  value: string | undefined
  open: boolean
  setOpen: (open: boolean) => void
  select: (value: string) => void
  register: (value: string, label: string, disabled: boolean) => void
  unregister: (value: string) => void
  labelFor: (value: string | undefined) => string | undefined
  rows: ListboxRow[]
  /** Closes the panel; focus inside it returns to the trigger. */
  close: () => void
  reduce: boolean
  progress: MotionValue<number>
  triggerId: string
  listId: string
  disabled: boolean
  placement: Placement
  setPlacement: (p: Placement) => void
}

const SelectContext = createContext<SelectContextValue | null>(null)
// The option keyboard focus is on, resolved during render by the content.
const ActiveOptionContext = createContext<string | undefined>(undefined)

function useSelectContext(component: string) {
  const ctx = useContext(SelectContext)
  if (!ctx) throw new Error(`${component} must be used within <Select>`)
  return ctx
}

export interface SelectProps {
  value?: string
  defaultValue?: string
  onValueChange?: (value: string) => void
  /**
   * Controlled open state of the panel. A layout that stacks selects can hold
   * this to keep exactly one panel open — the panel is absolutely positioned
   * inside its field, so two open at once paint over each other's options.
   */
  open?: boolean
  /** Uncontrolled initial open state. Default false. */
  defaultOpen?: boolean
  /**
   * Fires whenever the panel opens or closes. The panel is absolutely
   * positioned inside the field, so a layout that stacks selects has to know
   * which one is open to paint it above its neighbours.
   */
  onOpenChange?: (open: boolean) => void
  disabled?: boolean
  className?: string
  children: ReactNode
}

export function Select({
  value,
  defaultValue,
  onValueChange,
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  disabled = false,
  className,
  children,
}: SelectProps) {
  const reduce = useReducedMotion() ?? false
  const baseId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const [internalOpen, setInternalOpen] = useState(defaultOpen)
  const [internal, setInternal] = useState(defaultValue)
  const [labels, setLabels] = useState<Map<string, { label: string; disabled: boolean }>>(new Map())
  const [placement, setPlacement] = useState<Placement>('bottom')

  const controlled = value !== undefined
  const current = controlled ? value : internal
  const openControlled = openProp !== undefined
  const open = !disabled && (openControlled ? openProp : internalOpen)
  const progress = useMotionValue(open ? 1 : 0)

  const setOpen = useCallback(
    (next: boolean) => {
      if (!openControlled) setInternalOpen(next)
      onOpenChange?.(next)
    },
    [onOpenChange, openControlled],
  )

  // The panel turns inert as it closes, which would drop focus held inside it
  // on the page body. Hand it back to the trigger before that happens.
  const close = useCallback(() => {
    const trigger = document.getElementById(`${baseId}-trigger`)
    if (
      (rootRef.current?.contains(document.activeElement) ||
        document.getElementById(`${baseId}-list`)?.contains(document.activeElement)) &&
      document.activeElement !== trigger
    )
      trigger?.focus()
    setOpen(false)
  }, [baseId, setOpen])

  const select = useCallback(
    (next: string) => {
      if (!controlled) setInternal(next)
      onValueChange?.(next)
      close()
    },
    [controlled, onValueChange, close],
  )

  const register = useCallback((v: string, label: string, disabled: boolean) => {
    setLabels((m) => {
      const entry = m.get(v)
      if (entry?.label === label && entry.disabled === disabled) return m
      return new Map(m).set(v, { label, disabled })
    })
  }, [])
  const unregister = useCallback((v: string) => {
    setLabels((m) => {
      if (!m.has(v)) return m
      const next = new Map(m)
      next.delete(v)
      return next
    })
  }, [])

  // Reduced motion has no travel, so the progress only carries a short fade.
  useEffect(() => {
    const animation = animate(
      progress,
      open ? 1 : 0,
      reduce ? { duration: 0.12 } : open ? UNFOLD_SPRING : UNFOLD_EXIT,
    )
    return () => animation.stop()
  }, [open, progress, reduce])

  const rows = useMemo(
    () =>
      Array.from(labels, ([id, entry]) => ({
        id,
        label: entry.label,
        disabled: entry.disabled,
      })),
    [labels],
  )

  const ctx = useMemo<SelectContextValue>(
    () => ({
      value: current,
      open,
      setOpen,
      select,
      register,
      unregister,
      labelFor: (v) => (v === undefined ? undefined : labels.get(v)?.label),
      rows,
      close,
      reduce,
      progress,
      triggerId: `${baseId}-trigger`,
      listId: `${baseId}-list`,
      disabled,
      placement,
      setPlacement,
    }),
    [
      current,
      open,
      setOpen,
      select,
      register,
      unregister,
      labels,
      rows,
      close,
      reduce,
      progress,
      baseId,
      disabled,
      placement,
    ],
  )

  return (
    <SelectContext.Provider value={ctx}>
      <Popover.Root
        open={open && !disabled}
        onOpenChange={(next) => (next ? setOpen(true) : close())}
      >
        <div ref={rootRef} className={cn('relative min-w-0', className)}>
          {children}
        </div>
      </Popover.Root>
    </SelectContext.Provider>
  )
}

export interface SelectTriggerProps {
  className?: string
  children: ReactNode
  'aria-label'?: string
  'aria-invalid'?: boolean
  'aria-describedby'?: string
}

export function SelectTrigger({
  className,
  children,
  'aria-label': ariaLabel,
  'aria-invalid': ariaInvalid,
  'aria-describedby': ariaDescribedBy,
}: SelectTriggerProps) {
  const ctx = useSelectContext('SelectTrigger')
  const isTop = ctx.placement === 'top'
  // The edge facing the panel flattens while the panel is attached to it and
  // rounds back as the panel pulls away — the two pinch apart — on the same
  // curve the panel moves on. The far edge stays rounded.
  const nearRadius = useTransform(ctx.progress, [0, 0.2, 0.4, 1], [RADIUS, 0, 0, RADIUS])
  const rotate = useTransform(ctx.progress, (p) =>
    ctx.reduce ? (ctx.open ? 180 : 0) : Math.min(1, Math.max(0, p)) * 180,
  )
  return (
    <Popover.Trigger asChild>
      <motion.button
        type="button"
        id={ctx.triggerId}
        aria-label={ariaLabel}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedBy}
        disabled={ctx.disabled}
        aria-haspopup="listbox"
        aria-expanded={ctx.open}
        aria-controls={ctx.listId}
        onKeyDown={(event) => {
          if (!ctx.open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
            event.preventDefault()
            ctx.setOpen(true)
          }
        }}
        style={{
          borderTopLeftRadius: ctx.reduce || !isTop ? RADIUS : nearRadius,
          borderTopRightRadius: ctx.reduce || !isTop ? RADIUS : nearRadius,
          borderBottomLeftRadius: ctx.reduce || isTop ? RADIUS : nearRadius,
          borderBottomRightRadius: ctx.reduce || isTop ? RADIUS : nearRadius,
        }}
        className={cn(
          'relative z-10 flex min-h-8 w-full items-center justify-between gap-1.5 border border-input bg-field px-2 py-1 text-sm font-normal text-foreground transition-colors duration-150 outline-none motion-reduce:transition-none',
          'hover:border-border-strong focus-visible:border-border-strong focus-visible:ring-1 focus-visible:ring-ring',
          'disabled:pointer-events-none disabled:opacity-50',
          className,
        )}
      >
        {children}
        <motion.span aria-hidden style={{ rotate }} className="text-muted-foreground">
          <ChevronDown className="size-3.5" />
        </motion.span>
      </motion.button>
    </Popover.Trigger>
  )
}

export interface SelectValueProps {
  placeholder?: string
  className?: string
}

export function SelectValue({ placeholder, className }: SelectValueProps) {
  const ctx = useSelectContext('SelectValue')
  const label = ctx.labelFor(ctx.value)
  return (
    <span className={cn(label ? 'text-foreground' : 'text-muted-foreground', className)}>
      {label ?? placeholder ?? 'Select'}
    </span>
  )
}

export interface SelectContentProps {
  className?: string
  children: ReactNode
  positionOnlyHighlight?: boolean
  /** Keep hidden options registered without retaining a Radix dismissal layer. */
  keepMounted?: boolean
}

export function SelectContent({
  className,
  children,
  positionOnlyHighlight,
  keepMounted = true,
}: SelectContentProps) {
  const ctx = useSelectContext('SelectContent')
  const panelRef = useRef<HTMLDivElement>(null)
  const scrollTop = useRef(0)
  const setPanelRef = useCallback((node: HTMLDivElement | null) => {
    if (panelRef.current) scrollTop.current = panelRef.current.scrollTop
    panelRef.current = node
    if (node) node.scrollTop = scrollTop.current
  }, [])
  const [height, setHeight] = useState(0)
  const { open, progress, reduce, setPlacement } = ctx
  const ignoreTrigger = useCallback(
    (target: Element) => Boolean(document.getElementById(ctx.triggerId)?.contains(target)),
    [ctx.triggerId],
  )
  useDismiss(open, ctx.close, panelRef, { escape: false, ignore: ignoreTrigger })
  const { activeId, onKeyDown } = useListbox({
    open,
    rows: ctx.rows,
    selected: ctx.value,
    list: panelRef,
  })

  // Hidden options still register their labels, but must not own a dismissal layer.
  // Reparent the panel after exit and restore its scroll offset when reopening.
  const [exiting, setExiting] = useState(false)
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (!open) setExiting(true)
  }
  const present = open || exiting
  useMotionValueEvent(progress, 'animationComplete', () => {
    if (progress.get() === 0) setExiting(false)
  })

  useLayoutEffect(() => {
    const node = panelRef.current
    if (!node || !present) return
    const measure = () => setHeight(node.offsetHeight)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [present])

  // On open, flip upward when there isn't room below and there's more above.
  useLayoutEffect(() => {
    if (!open) return
    const trigger = document.getElementById(ctx.triggerId)
    const node = panelRef.current
    if (!trigger || !node) return
    const rect = trigger.getBoundingClientRect()
    // The currently available space can already constrain offsetHeight. Use
    // the full content height when deciding whether the menu should flip.
    const h = node.scrollHeight
    const below = window.innerHeight - rect.bottom
    const above = rect.top
    setPlacement(below < h + 16 && above > below ? 'top' : 'bottom')
  }, [open, ctx.triggerId, setPlacement])

  const surface = useMenuSurface(progress, reduce, ctx.placement, 0, height)
  if (!keepMounted && !present) return null

  const panel = (
    <motion.div
      layoutRoot
      layoutScroll
      data-framer-portal-id="select"
      data-canvas-controls
      ref={setPanelRef}
      id={ctx.listId}
      role="listbox"
      aria-labelledby={ctx.triggerId}
      aria-hidden={!open}
      inert={!open}
      onKeyDown={(event) => {
        // Tab leaves the list from the trigger, so focus moves on to the
        // control after the select rather than into the closing panel.
        event.stopPropagation()
        if (event.key === 'Escape') {
          event.preventDefault()
          ctx.close()
        } else if (event.key === 'Tab') ctx.close()
        else onKeyDown(event)
      }}
      style={{
        position: present ? undefined : 'fixed',
        visibility: present ? undefined : 'hidden',
        maxHeight: present ? undefined : 0,
        borderWidth: present ? undefined : 0,
        ...surface,
        pointerEvents: open ? 'auto' : 'none',
      }}
      // flush against the trigger, then separates into its own rounded pill;
      // sits above or below depending on available space
      className={cn(
        'nodrag nowheel z-[1200] max-h-[var(--radix-popover-content-available-height)] max-w-[calc(100vw-24px)] min-w-[var(--radix-popover-trigger-width)] overflow-y-auto rounded-[var(--radius-dialog)] border border-border bg-popover text-sm font-normal text-popover-foreground shadow-dropdown',
        className,
      )}
    >
      <ActiveOptionContext.Provider value={activeId}>
        <motion.div initial={false} animate={open ? 'show' : 'hidden'} className="p-2">
          <MenuList positionOnly={positionOnlyHighlight}>{children}</MenuList>
        </motion.div>
      </ActiveOptionContext.Provider>
    </motion.div>
  )
  return (
    <Popover.Portal forceMount>
      {present ? (
        <Popover.Content
          forceMount
          asChild
          side={ctx.placement}
          sideOffset={GAP}
          align="start"
          collisionPadding={12}
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            // Reparenting the registered options into the popover can drop the
            // listbox hook's focus. Restore it after Radix mounts its focus scope.
            if (document.activeElement?.id === ctx.triggerId)
              panelRef.current
                ?.querySelector<HTMLElement>('[data-listbox-id][tabindex="0"]')
                ?.focus()
          }}
          onCloseAutoFocus={(event) => event.preventDefault()}
        >
          {panel}
        </Popover.Content>
      ) : (
        panel
      )}
    </Popover.Portal>
  )
}

export interface SelectItemProps {
  value: string
  label?: string
  onMouseEnter?: () => void
  onFocus?: React.FocusEventHandler<HTMLDivElement>
  disabled?: boolean
  className?: string
  children: ReactNode
}

export function SelectItem({
  value,
  disabled = false,
  className,
  onMouseEnter,
  onFocus,
  label: explicitLabel,
  children,
}: SelectItemProps) {
  const ctx = useSelectContext('SelectItem')
  const { register, unregister } = ctx
  const activeId = useContext(ActiveOptionContext)
  const selected = ctx.value === value
  const label = explicitLabel ?? (typeof children === 'string' ? children : value)

  useLayoutEffect(() => {
    register(value, label, disabled)
  }, [register, value, label, disabled])
  useLayoutEffect(() => () => unregister(value), [unregister, value])

  return (
    <motion.div
      onMouseEnter={onMouseEnter}
      onFocus={onFocus}
      variants={ctx.reduce ? undefined : ITEM_VARIANTS}
    >
      <button
        type="button"
        role="option"
        aria-selected={selected}
        disabled={disabled}
        // One tab stop: the active option, which focus follows while open.
        tabIndex={activeId === value ? 0 : -1}
        data-listbox-id={value}
        onClick={() => ctx.select(value)}
        className={cn(
          'relative flex min-h-8 w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm font-normal transition-colors outline-none',
          selected
            ? 'bg-muted text-foreground'
            : 'text-muted-foreground hover:text-foreground focus-visible:text-foreground',
          'disabled:pointer-events-none disabled:opacity-50',
          className,
        )}
      >
        {children}
        {selected ? <Check className="h-3.5 w-3.5 shrink-0" /> : null}
      </button>
    </motion.div>
  )
}
