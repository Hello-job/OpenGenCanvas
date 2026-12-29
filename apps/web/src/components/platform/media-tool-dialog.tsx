import type { ReactNode } from 'react'
import { cn } from '@opengencanvas/ui/lib/utils'
import { X } from 'lucide-react'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { IconButton } from '@opengencanvas/ui/components/ui/button'

export function MediaToolDialog({
  title,
  children,
  busy,
  close,
  returnFocus,
  className,
}: {
  title: string
  children: ReactNode
  busy: boolean
  className?: string
  returnFocus?: () => HTMLElement | null
  close: () => void
}) {
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !busy) close()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/75 backdrop-blur-sm" />
        <Dialog.Content
          aria-describedby={undefined}
          onCloseAutoFocus={
            returnFocus
              ? (event) => {
                  const target = returnFocus()
                  if (!target) return
                  event.preventDefault()
                  target.focus({ preventScroll: true })
                }
              : undefined
          }
          onPointerDownOutside={(event) => event.preventDefault()}
          className={cn(
            'fixed top-1/2 left-1/2 z-50 flex max-h-[96dvh] w-[min(800px,calc(100vw-24px))] -translate-x-1/2 -translate-y-1/2 flex-col gap-3 overflow-y-auto rounded-[var(--radius-dialog)] border border-border bg-popover p-4 text-sm text-foreground shadow-panel outline-none sm:p-5',
            className,
          )}
        >
          <div className="flex items-center justify-between">
            <Dialog.Title className="font-semibold">{title}</Dialog.Title>
            <Dialog.Close asChild>
              <IconButton aria-label={'关闭' + title} disabled={busy}>
                <X />
              </IconButton>
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
