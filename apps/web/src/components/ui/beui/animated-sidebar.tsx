'use client'
// Selected provider/width/trigger behavior adapted from Beui Animated Sidebar (MIT).
// Mobile focus, dismissal and scroll locking use the existing Beui/Radix Dialog.
import { motion, useReducedMotion } from 'motion/react'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { Button, type ButtonProps } from '@opengencanvas/ui/components/ui/beui/button/base'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { cn } from '@opengencanvas/ui/lib/utils'

const MOBILE_QUERY = '(max-width: 767px)'
const SidebarContext = createContext<{
  open: boolean
  isMobile: boolean
  openMobile: boolean
  setOpenMobile: (open: boolean) => void
  toggleSidebar: () => void
} | null>(null)

function subscribeToMobile(callback: () => void) {
  const query = window.matchMedia(MOBILE_QUERY)
  query.addEventListener('change', callback)
  return () => query.removeEventListener('change', callback)
}
const getMobileSnapshot = () => window.matchMedia(MOBILE_QUERY).matches
const getServerSnapshot = () => false

export function useAnimatedSidebar() {
  const context = useContext(SidebarContext)
  if (!context) throw new Error('Sidebar parts require AnimatedSidebarProvider')
  return context
}

export function AnimatedSidebarProvider({
  open,
  onOpenChange,
  children,
  className,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  children: ReactNode
  className?: string
}) {
  const isMobile = useSyncExternalStore(subscribeToMobile, getMobileSnapshot, getServerSnapshot)
  const [openMobile, setOpenMobile] = useState(false)
  const toggleSidebar = useCallback(() => {
    if (isMobile) setOpenMobile((current) => !current)
    else onOpenChange(!open)
  }, [isMobile, onOpenChange, open])

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === 'b' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        toggleSidebar()
      }
    }
    window.addEventListener('keydown', handleShortcut)
    return () => window.removeEventListener('keydown', handleShortcut)
  }, [toggleSidebar])

  return (
    <SidebarContext.Provider value={{ open, isMobile, openMobile, setOpenMobile, toggleSidebar }}>
      <Dialog.Root open={openMobile} onOpenChange={setOpenMobile}>
        <div className={className}>{children}</div>
      </Dialog.Root>
    </SidebarContext.Provider>
  )
}

export function AnimatedSidebar({ children }: { children: ReactNode }) {
  const { open, isMobile } = useAnimatedSidebar()
  const reduce = useReducedMotion()
  if (isMobile) {
    return (
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-y-0 left-0 z-50 flex w-60 max-w-[calc(100vw-16px)] flex-col border-r border-line bg-sidebar"
        >
          <Dialog.Title className="sr-only">平台导航</Dialog.Title>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    )
  }
  return (
    <motion.aside
      aria-label="工作空间"
      data-state={open ? 'expanded' : 'collapsed'}
      initial={false}
      animate={{ width: open ? 240 : 64 }}
      transition={{ duration: reduce ? 0 : 0.2, ease: [0.4, 0, 0.2, 1] }}
      className="hidden h-full shrink-0 flex-col overflow-hidden bg-sidebar data-[state=collapsed]:bg-workspace md:flex"
    >
      {children}
    </motion.aside>
  )
}

export function AnimatedSidebarTrigger({
  className,
  onClick,
  restoreFocus = true,
  ...props
}: ButtonProps & { restoreFocus?: boolean }) {
  const { open, isMobile, openMobile, toggleSidebar } = useAnimatedSidebar()
  const expanded = isMobile ? openMobile : open
  const button = (
    <Button
      {...props}
      type="button"
      variant="ghost"
      size="icon"
      aria-expanded={expanded}
      aria-label={expanded ? '收起侧栏' : '展开侧栏'}
      onClick={(event) => {
        onClick?.(event)
        if (!event.defaultPrevented && !isMobile) toggleSidebar()
      }}
      className={cn('size-8 shrink-0 [&_svg]:size-3.5', className)}
    />
  )
  return (
    <Tooltip content={expanded ? '收起侧栏' : '展开侧栏'} side="right" disabled={isMobile}>
      {isMobile ? (
        restoreFocus ? (
          <Dialog.Trigger asChild>{button}</Dialog.Trigger>
        ) : (
          <Dialog.Close asChild>{button}</Dialog.Close>
        )
      ) : (
        button
      )}
    </Tooltip>
  )
}
