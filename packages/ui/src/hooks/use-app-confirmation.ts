import { createContext, useCallback, useContext, useEffect, useRef } from 'react'
import type { Confirm, ConfirmationOptions } from '@opengencanvas/ui/hooks/use-confirmation'

export const ConfirmationContext = createContext<Confirm | null>(null)

export function useAppConfirmation() {
  const confirm = useContext(ConfirmationContext)
  const scope = useRef<AbortController | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    scope.current = controller
    return () => {
      controller.abort()
      scope.current = null
    }
  }, [])
  return useCallback(
    (request: string | ConfirmationOptions) => {
      if (!confirm) throw new Error('ConfirmationProvider is required')
      if (!scope.current) return Promise.resolve(false)
      const options =
        typeof request === 'string'
          ? { title: '确认操作', description: request, confirmLabel: '确定' }
          : request
      return confirm(options, scope.current.signal)
    },
    [confirm],
  )
}
