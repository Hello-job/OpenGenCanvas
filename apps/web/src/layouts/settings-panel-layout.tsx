import type { ReactNode } from 'react'
import { X } from 'lucide-react'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { IconButton } from '@opengencanvas/ui/components/ui/button'

export function SettingsPanelLayout({
  title,
  navigationLabel,
  navigation,
  sidebarFooter,
  children,
  onClose,
  restoreFocus,
}: {
  title: string
  navigationLabel: string
  navigation: ReactNode
  sidebarFooter?: ReactNode
  children: ReactNode
  onClose?: () => void
  restoreFocus?: () => void
}) {
  const content = (
    <div className="relative flex h-full min-h-0 flex-col sm:flex-row">
      <aside className="flex shrink-0 flex-col bg-sidebar p-4 sm:w-48 sm:p-5">
        {onClose ? (
          <Dialog.Title className="mb-5 font-medium text-muted-foreground">{title}</Dialog.Title>
        ) : (
          <h1 className="mb-5 text-sm font-medium text-muted-foreground">{title}</h1>
        )}
        <nav
          aria-label={navigationLabel}
          className="flex gap-1 overflow-x-auto pr-8 sm:flex-col sm:pr-0"
        >
          {navigation}
        </nav>
        {sidebarFooter}
      </aside>
      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain bg-surface p-5 sm:rounded-l-2xl sm:p-8">
        {children}
      </div>
      {onClose && (
        <IconButton
          aria-label={`关闭${title}`}
          className="absolute top-3 right-3"
          onClick={onClose}
        >
          <X />
        </IconButton>
      )}
    </div>
  )
  if (!onClose) return <section className="h-full min-h-0">{content}</section>
  return (
    <Dialog.Root
      open
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content
          aria-describedby={undefined}

          onCloseAutoFocus={(event) => {
            event.preventDefault()
            restoreFocus?.()
          }}
          className="fixed inset-0 z-50 overflow-hidden bg-popover text-foreground shadow-panel sm:inset-auto sm:top-1/2 sm:left-1/2 sm:h-[min(680px,calc(100dvh-64px))] sm:w-[min(960px,calc(100vw-64px))] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[var(--radius-dialog)] sm:border sm:border-border"
        >
          {content}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
