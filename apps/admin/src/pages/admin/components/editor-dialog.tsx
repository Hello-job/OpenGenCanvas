import { adminMessages as messages } from '@/i18n/messages/admin'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { useState, type ReactNode, type ComponentProps } from 'react'
import { cn } from '@opengencanvas/ui/lib/utils'
import { useBlocker } from '@tanstack/react-router'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { X } from 'lucide-react'

export function EditorCancel({ disabled }: { disabled?: boolean }) {
  return (
    <Dialog.Close asChild>
      <Button variant="outline" disabled={disabled}>
        {messages.cancel}
      </Button>
    </Dialog.Close>
  )
}

export function EditorBody({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      className={cn(
        'admin-editor-body min-h-0 flex-auto overflow-y-auto overscroll-contain px-(--admin-dialog-inset) py-1',
        className,
      )}
      {...props}
    />
  )
}

export function EditorFooter({ className, ...props }: ComponentProps<'footer'>) {
  return (
    <footer
      className={cn(
        'flex shrink-0 flex-wrap items-center justify-end gap-2 px-(--admin-dialog-inset) pt-3 pb-4',
        className,
      )}
      {...props}
    />
  )
}

const editorSizes = {
  sm: 'max-w-(--admin-dialog-sm)',
  md: 'max-w-(--admin-dialog-md)',
  lg: 'max-w-(--admin-dialog-lg)',
  xl: 'max-w-(--admin-dialog-xl)',
} as const

type EditorProps = {
  title: string
  size?: keyof typeof editorSizes
  dirty: boolean
  busy: boolean
  close: () => void
  children: ReactNode
}

export function EditorDialog({ title, size = 'lg', dirty, busy, close, children }: EditorProps) {
  const confirmAction = useAppConfirmation()

  const [returnFocus] = useState(() =>
    typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  )
  const confirmDiscard = () =>
    confirmAction({
      title: messages.discardTitle,
      cancelLabel: messages.continueEditing,
      confirmLabel: messages.discard,
      destructive: true,
    })
  useBlocker({
    shouldBlockFn: async () => busy || (dirty && !(await confirmDiscard())),
    enableBeforeUnload: dirty || busy,
  })
  const attemptClose = async () => {
    if (busy) return
    if (!dirty || (await confirmDiscard())) close()
  }
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) void attemptClose()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="bg-admin-shade fixed inset-0 z-[100]" />
        <Dialog.Content
          className={cn(Dialog.centeredContentClassName, 'admin-editor', editorSizes[size])}
          aria-describedby={undefined}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true })
          }}
          onEscapeKeyDown={(event) => {
            event.preventDefault()
            if (
              event.target instanceof Element &&
              event.target.matches('[role=combobox][aria-expanded=true]')
            )
              return
            void attemptClose()
          }}
          // Confirmation dialogs temporarily take focus; only pointer dismissal abandons a draft.
          onFocusOutside={(event) => event.preventDefault()}
          onPointerDownOutside={(event) => {
            event.preventDefault()
            void attemptClose()
          }}
        >
          <header className="flex shrink-0 items-center justify-between gap-3 px-(--admin-dialog-inset) pt-3.5 pb-2">
            <Dialog.Title className="min-w-0 wrap-anywhere">{title}</Dialog.Title>
            <Button
              variant="ghost"
              size="icon"
              aria-label={messages.closeEditor}
              disabled={busy}
              onClick={attemptClose}
              className="shrink-0"
            >
              <X size={16} />
            </Button>
          </header>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
