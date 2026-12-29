import { teamsMessages } from '@/i18n/messages/teams'
import type { ReactNode } from 'react'
import { usePanelNavigationGuard } from '@opengencanvas/ui/hooks/use-panel-navigation-guard'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { X } from 'lucide-react'
import { cn } from '@opengencanvas/ui/lib/utils'
export function TeamDialog({
  title,
  open,
  busy,
  onClose,
  children,
  drawer = false,
  dirty = false,
  restoreFocus,
}: {
  title: string
  open: boolean
  busy: boolean
  onClose: () => void
  children: ReactNode
  drawer?: boolean
  dirty?: boolean
  restoreFocus?: () => void
}) {
  usePanelNavigationGuard(() => !open || !busy, open && (busy || dirty))
  const close = () => {
    if (!busy) onClose()
  }
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) void close()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay
          className={cn('fixed inset-0 z-[60]', drawer ? 'bg-black/25' : 'bg-black/60')}
        />
        <Dialog.Content
          aria-describedby={undefined}
          onCloseAutoFocus={(event) => {
            if (restoreFocus) {
              event.preventDefault()
              restoreFocus()
            }
          }}

          onEscapeKeyDown={(event) => {
            if (busy) event.preventDefault()
          }}
          onInteractOutside={(event) => {
            if (busy) event.preventDefault()
          }}
          className={cn(
            'fixed z-[60] max-h-[calc(100dvh-32px)] overflow-y-auto rounded-[var(--radius-dialog)] border border-border bg-popover p-6',
            drawer
              ? 'inset-y-2 right-2 w-[min(360px,calc(100vw-16px))]'
              : 'top-1/2 left-1/2 w-[min(440px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2',
          )}
        >
          <div className="mb-5 flex items-center justify-between gap-3">
            <Dialog.Title>{title}</Dialog.Title>
            <IconButton
              aria-label={teamsMessages.close}
              disabled={busy}
              onClick={() => void close()}
            >
              <X />
            </IconButton>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
