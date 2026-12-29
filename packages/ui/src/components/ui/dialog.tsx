// Adapted from shadcn/ui Dialog (MIT). Callers compose the portal, overlay and
// content to support centered dialogs, fullscreen editors and custom portal hosts.
import type { ComponentProps } from 'react'
import * as Primitive from '@radix-ui/react-dialog'
import { cn } from '@opengencanvas/ui/lib/utils'

export const Root = Primitive.Root
export const Portal = Primitive.Portal

export function Trigger(props: ComponentProps<typeof Primitive.Trigger>) {
  return <Primitive.Trigger data-slot="dialog-trigger" {...props} />
}

export function Close(props: ComponentProps<typeof Primitive.Close>) {
  return <Primitive.Close data-slot="dialog-close" {...props} />
}

export function Overlay({ className, ...props }: ComponentProps<typeof Primitive.Overlay>) {
  return (
    <Primitive.Overlay
      data-slot="dialog-overlay"
      aria-hidden="true"
      className={cn('fixed inset-0', className)}
      {...props}
    />
  )
}

export function Content({ className, ...props }: ComponentProps<typeof Primitive.Content>) {
  return (
    <Primitive.Content
      data-slot="dialog-content"
      className={cn('text-sm font-normal outline-none', className)}
      {...props}
    />
  )
}

export function Title({ className, ...props }: ComponentProps<typeof Primitive.Title>) {
  return (
    <Primitive.Title
      data-slot="dialog-title"
      className={cn('text-sm font-normal', className)}
      {...props}
    />
  )
}

export function Description(props: ComponentProps<typeof Primitive.Description>) {
  return <Primitive.Description data-slot="dialog-description" {...props} />
}

export const centeredContentClassName =
  'fixed top-1/2 left-1/2 z-[101] flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden overscroll-contain rounded-[var(--radius-dialog)] border border-border bg-popover text-foreground shadow-panel'
