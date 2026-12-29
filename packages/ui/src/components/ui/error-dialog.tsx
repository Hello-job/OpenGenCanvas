import { useEffect, useId, useRef, type ReactNode } from 'react'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { cn } from '@opengencanvas/ui/lib/utils'

export function ErrorDialog({
  open,
  onDismiss,
  children,
}: {
  open: boolean
  onDismiss: () => void
  children: ReactNode
}) {
  const opener = useRef<HTMLElement | null>(null)
  const close = useRef<HTMLButtonElement>(null)
  const descriptionId = useId()
  // A submitting button can lose focus when it becomes disabled before a request fails.
  useEffect(() => {
    if (open) return
    const remember = (event: FocusEvent) => {
      if (
        event.target instanceof HTMLElement &&
        event.target !== document.body &&
        !event.target.closest('[inert]')
      )
        opener.current = event.target
    }
    document.addEventListener('focusin', remember)
    return () => document.removeEventListener('focusin', remember)
  }, [open])
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onDismiss()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[11000] bg-black/60" />
        <Dialog.Content
          role="alertdialog"
          aria-describedby={descriptionId}

          className={cn(Dialog.centeredContentClassName, 'z-[11001] max-w-sm gap-4 p-5')}
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            if (
              document.activeElement instanceof HTMLElement &&
              document.activeElement !== document.body
            )
              opener.current = document.activeElement
            close.current?.focus()
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            if (opener.current?.isConnected) opener.current.focus({ preventScroll: true })
          }}
        >
          <Dialog.Title className="font-medium">操作提示</Dialog.Title>
          <div id={descriptionId} className="min-h-0 space-y-2 overflow-y-auto wrap-anywhere">
            {children}
          </div>
          <Dialog.Close asChild>
            <Button ref={close} className="shrink-0 self-end">
              知道了
            </Button>
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
