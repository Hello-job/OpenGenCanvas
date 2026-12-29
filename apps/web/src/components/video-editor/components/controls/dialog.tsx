import * as DialogPrimitive from '@opengencanvas/ui/components/ui/dialog'
import { X } from 'lucide-react'
import type { ComponentProps } from 'react'
import { cn } from '@opengencanvas/ui/lib/utils'

export const Dialog = DialogPrimitive.Root
const DialogPortal = DialogPrimitive.Portal
export function DialogOverlay({
  className,
  ...props
}: ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn('fixed inset-0 z-[1500] overscroll-contain bg-black/60', className)}
      {...props}
    />
  )
}

export function DialogContent({
  portalContainer,
  className,
  children,
  showCloseButton = true,
  showOverlay = true,
  closeLabel = '关闭',
  closeButtonClassName,
  ...props
}: ComponentProps<typeof DialogPrimitive.Content> & {
  portalContainer?: ComponentProps<typeof DialogPortal>['container']
  showCloseButton?: boolean
  showOverlay?: boolean
  closeLabel?: string
  closeButtonClassName?: string
}) {
  return (
    <DialogPortal container={portalContainer}>
      {showOverlay && <DialogOverlay />}
      <DialogPrimitive.Content
        data-slot="dialog-content"
        className={cn(
          'fixed top-1/2 left-1/2 z-[1500] w-[calc(100%-2rem)] max-w-[460px] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-dialog border border-border bg-popover text-popover-foreground shadow-panel outline-none',
          className,
        )}
        {...props}
      >
        {children}
        {showCloseButton ? (
          <DialogPrimitive.Close
            className={cn(
              'absolute top-5 right-5 grid h-8 w-8 place-items-center rounded-control text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring/50',
              closeButtonClassName,
            )}
          >
            <X aria-hidden="true" className="h-4 w-4" />
            <span className="sr-only">{closeLabel}</span>
          </DialogPrimitive.Close>
        ) : null}
      </DialogPrimitive.Content>
    </DialogPortal>
  )
}

export const DialogTitle = DialogPrimitive.Title
export const DialogTrigger = DialogPrimitive.Trigger
export const DialogDescription = DialogPrimitive.Description
export const DialogClose = DialogPrimitive.Close
