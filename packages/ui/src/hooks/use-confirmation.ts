import { useCallback, useEffect, useRef, useState } from 'react'

export type ConfirmationOptions = {
  title: string
  description?: string
  cancelLabel?: string
  confirmLabel: string
  destructive?: boolean
}
export type Confirm = (options: ConfirmationOptions, signal?: AbortSignal) => Promise<boolean>

export function useConfirmation() {
  const [dialog, setDialog] = useState<{ open: boolean; options?: ConfirmationOptions }>({
    open: false,
  })
  const pending = useRef<{ resolve: (answer: boolean) => void; dispose: () => void } | null>(null)
  const returnFocus = useRef<HTMLElement | null>(null)
  const answer = useCallback((accepted: boolean) => {
    const request = pending.current
    if (!request) return
    pending.current = null
    request.dispose()
    setDialog((current) => ({ ...current, open: false }))
    request.resolve(accepted)
  }, [])
  const confirm = useCallback<Confirm>(
    (options, signal) =>
      new Promise((resolve) => {
        if (pending.current || signal?.aborted) {
          resolve(false)
          return
        }
        const focused = typeof document === 'undefined' ? null : document.activeElement
        if (focused instanceof HTMLElement && !focused.closest('[role="alertdialog"]')) {
          const popup = focused.closest<HTMLElement>(
            '[data-framer-portal-id="popover"], [role="listbox"], [role="menu"]',
          )
          const trigger = popup?.id
            ? Array.from(document.querySelectorAll<HTMLElement>('[aria-controls]')).find(
                (element) => element.getAttribute('aria-controls')?.split(/\s+/).includes(popup.id),
              )
            : undefined
          returnFocus.current = trigger ?? focused
        }
        const abort = () => {
          if (pending.current === request) answer(false)
        }
        const request = { resolve, dispose: () => signal?.removeEventListener('abort', abort) }
        pending.current = request
        signal?.addEventListener('abort', abort, { once: true })
        setDialog({ open: true, options })
      }),
    [answer],
  )
  const restoreFocus = useCallback(() => {
    if (returnFocus.current?.isConnected) returnFocus.current.focus({ preventScroll: true })
  }, [])
  useEffect(
    () => () => {
      pending.current?.dispose()
      pending.current?.resolve(false)
      pending.current = null
    },
    [],
  )
  return { confirm, dialog: { ...dialog, answer, restoreFocus } }
}
