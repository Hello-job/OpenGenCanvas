import type { ReactNode } from 'react'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { X } from 'lucide-react'
import { cn } from '@opengencanvas/ui/lib/utils'

export function StudioDialog({
  title,
  open,
  onOpenChange,
  children,
  className,
  locked = false,
}: {
  title: string
  open: boolean
  onOpenChange: (open: boolean) => void
  children: ReactNode
  className?: string
  locked?: boolean
}) {
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!locked) onOpenChange(next)
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[150] bg-black/65" />
        <Dialog.Content
          aria-describedby={undefined}
          className={cn(
            'fixed top-1/2 left-1/2 z-[151] flex max-h-[90dvh] w-[480px] max-w-[calc(100vw-24px)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[var(--radius-dialog)] border border-border bg-popover text-sm shadow-panel',
            className,
          )}
        >
          <div className="flex min-h-12 shrink-0 items-center justify-between border-b border-line px-4">
            <Dialog.Title>{title}</Dialog.Title>
            <IconButton aria-label="关闭" disabled={locked} onClick={() => onOpenChange(false)}>
              <X />
            </IconButton>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
