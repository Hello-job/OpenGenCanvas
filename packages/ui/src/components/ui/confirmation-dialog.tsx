import { useId, useRef, type ReactNode } from 'react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { cn } from '@opengencanvas/ui/lib/utils'
import type { useConfirmation } from '@opengencanvas/ui/hooks/use-confirmation'

export function ConfirmationDialog({
  open,
  options,
  answer,
  restoreFocus,
  children,
  confirmDisabled,
  wide,
  compact,
}: Omit<ReturnType<typeof useConfirmation>['dialog'], 'restoreFocus'> & {
  restoreFocus?: () => void
  children?: ReactNode
  confirmDisabled?: boolean
  wide?: boolean
  compact?: boolean
}) {
  const descriptionId = useId()
  const cancel = useRef<HTMLButtonElement>(null)
  const opener = useRef<HTMLElement | null>(null)
  const compactButton =
    compact && 'h-9 min-w-0 rounded-[var(--radius-control)] px-4 font-medium whitespace-nowrap'
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) answer(false)
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={cn('fixed inset-0 z-[10000]', !compact && 'bg-black/60')} />
        <Dialog.Content
          role="alertdialog"
          aria-describedby={options?.description ? descriptionId : undefined}

          onOpenAutoFocus={(event) => {
            event.preventDefault()
            if (!restoreFocus && document.activeElement instanceof HTMLElement)
              opener.current = document.activeElement
            cancel.current?.focus()
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            if (restoreFocus) restoreFocus()
            else if (opener.current?.isConnected) opener.current.focus({ preventScroll: true })
          }}
          className={cn(
            'fixed top-1/2 left-1/2 z-[10001] flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[var(--radius-dialog)] border border-border bg-popover p-6 text-sm text-foreground shadow-panel',
            wide ? 'max-w-2xl' : 'max-w-sm',
            compact && 'max-w-xs',
          )}
        >
          <Dialog.Title className="shrink-0 font-medium wrap-anywhere">
            {options?.title}
          </Dialog.Title>
          {(options?.description || children) && (
            <div
              className={cn(
                'mt-3 min-h-0 space-y-4 overflow-y-auto overscroll-contain',
                compact && 'mt-2 space-y-3',
              )}
            >
              {options?.description && (
                <p
                  id={descriptionId}
                  className={cn('leading-6 wrap-anywhere text-soft', compact && 'leading-5')}
                >
                  {options.description}
                </p>
              )}
              {children}
            </div>
          )}
          <div
            className={cn(
              'shrink-0 gap-2',
              compact
                ? 'mt-4 grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)]'
                : 'mt-6 flex flex-wrap justify-end',
            )}
          >
            <Button
              ref={cancel}
              variant={compact ? 'outline' : 'ghost'}
              className={cn(compactButton, compact && 'bg-field')}
              onClick={() => answer(false)}
            >
              {options?.cancelLabel ?? '取消'}
            </Button>
            <Button
              disabled={confirmDisabled}
              variant={options?.destructive ? 'outline' : 'primary'}
              className={cn(compactButton, options?.destructive && 'text-destructive')}
              onClick={() => answer(true)}
            >
              {options?.confirmLabel}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
