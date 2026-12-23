import { adminMessages as messages } from '@/i18n/messages/admin'
import { useAppConfirmation } from '@openmera/ui/hooks/use-app-confirmation'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import { useState, type ReactNode, type ComponentProps } from 'react'
import { cn } from '@openmera/ui/lib/utils'
import { useBlocker } from '@tanstack/react-router'
import * as Dialog from '@openmera/ui/components/ui/dialog'
import { X } from 'lucide-react'

export function EditorCancel({ disabled }: { disabled?: boolean }) {
  return (
    <Dialog.Close asChild>
      <Button variant="ghost" disabled={disabled}>
        {messages.cancel}
      </Button>
    </Dialog.Close>
  )
}

export function EditorBody({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      className={cn(
        'min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:px-8 sm:py-6',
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
        'flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-admin-line bg-field px-4 py-4 sm:px-8',
        className,
      )}
      {...props}
    />
  )
}

const editorSizes = {
  md: 'max-w-2xl',
  lg: 'max-w-4xl',
  xl: 'max-w-6xl',
} as const

type EditorProps = {
  title: string
  size?: keyof typeof editorSizes
  dirty: boolean
  busy: boolean
  close: () => void
  children: ReactNode
  className?: string
}

export function EditorDialog({
  title,
  size = 'lg',
  dirty,
  busy,
  close,
  children,
  className,
}: EditorProps) {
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
        <Dialog.Overlay className="fixed inset-0 z-[100] bg-black/50" />
        <Dialog.Content
          className={cn(
            Dialog.centeredContentClassName,
            'h-[min(52rem,calc(100dvh-2rem))] w-[calc(100%-2rem)]',
            editorSizes[size],
            className,
          )}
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
          <header className="flex min-h-16 shrink-0 items-center justify-between gap-4 border-b border-admin-line px-4 sm:px-8">
            <Dialog.Title className="min-w-0 py-2 font-semibold break-words">{title}</Dialog.Title>
            <Button
              variant="ghost"
              size="icon"
              aria-label={messages.closeEditor}
              disabled={busy}
              onClick={attemptClose}
              className="shrink-0"
            >
              <X size={14} />
            </Button>
          </header>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
