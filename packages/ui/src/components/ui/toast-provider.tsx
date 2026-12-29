import {
  Children,
  isValidElement,
  createContext,
  useContext,
  useId,
  useEffect,
  useRef,
  useMemo,
  type ReactNode,
} from 'react'
import {
  type ToastInput,
  AnimatedToastStack,
  useAnimatedToastStack,
} from '@opengencanvas/ui/components/ui/beui/animated-toast-stack'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { ErrorDialog } from './error-dialog'

type ToastActions = Pick<ReturnType<typeof useAnimatedToastStack>, 'showToast' | 'updateToast'> & {
  dismissToast: (id: string) => void
  modalErrors: boolean
}
const ToastContext = createContext<ToastActions | null>(null)

export function ToastProvider({
  children,
  modalErrors = false,
  transientErrors,
}: {
  children: ReactNode
  modalErrors?: boolean
  transientErrors?: ReadonlySet<string>
}) {
  const { toasts, showToast, updateToast, dismissToast, pause, resume } = useAnimatedToastStack({
    defaultDuration: 6000,
    limit: 3,
  })
  const {
    toasts: errors,
    showToast: showError,
    updateToast: updateError,
    dismissToast: dismissError,
    clearToasts: clearErrors,
  } = useAnimatedToastStack({ defaultDuration: 0 })
  const actions = useMemo(
    () => ({
      showToast: (input: ToastInput) =>
        modalErrors && input.status === 'error' && !transientErrors?.has(messageText(input.title))
          ? showError(input)
          : showToast(input),
      updateToast: (id: string, patch: Partial<ToastInput>) => {
        if (modalErrors) updateError(id, patch)
        if (!modalErrors || transientErrors) updateToast(id, patch)
      },
      dismissToast: (id: string) => {
        dismissError(id)
        dismissToast(id)
      },
      modalErrors,
    }),
    [
      modalErrors,
      transientErrors,
      showError,
      showToast,
      updateError,
      updateToast,
      dismissError,
      dismissToast,
    ],
  )
  return (
    <ToastContext.Provider value={actions}>
      {children}
      {modalErrors && (
        <ErrorDialog
          open={errors.length > 0}
          onDismiss={() => {
            clearErrors()
            for (const error of errors) error.onDismiss?.()
          }}
        >
          {errors.map((toast) => (
            <div key={toast.id}>
              {toast.title}
              {toast.action && (
                <Button variant="ghost" onClick={() => toast.action?.onClick(toast)}>
                  {toast.action.label}
                </Button>
              )}
            </div>
          ))}
        </ErrorDialog>
      )}
      <AnimatedToastStack
        toasts={toasts}
        onDismiss={(id) => {
          const toast = toasts.find((item) => item.id === id)
          dismissToast(id)
          toast?.onDismiss?.()
        }}
        position="top-center"
        placement="fixed"
        onPause={pause}
        onResume={resume}
      />
    </ToastContext.Provider>
  )
}

export function useNotifications() {
  const actions = useContext(ToastContext)
  return useMemo(() => {
    if (!actions) throw new Error('useNotifications requires ToastProvider')
    return {
      error: (title: string, options?: Pick<ToastInput, 'action' | 'id'>) =>
        actions.showToast({ title, status: 'error', ...options }),
      info: (title: string, options?: Pick<ToastInput, 'action' | 'id'>) =>
        actions.showToast({ title, status: 'info', ...options }),
      dismiss: actions.dismissToast,
    }
  }, [actions])
}

// The caller retains its error/disabled/recovery state. Only presentation is transient.
function messageText(node: ReactNode): string {
  return Children.toArray(node)
    .map((child): string => {
      if (typeof child === 'string' || typeof child === 'number') return String(child)
      return isValidElement<{ children?: ReactNode }>(child)
        ? messageText(child.props.children)
        : ''
    })
    .join('')
}

export function ErrorToast({
  message,
  action,
  onDismiss,
}: {
  onDismiss?: () => void
  message: ReactNode
  action?: { label: string; onClick: () => void }
}) {
  const actions = useContext(ToastContext)
  const sourceId = useId()
  const latest = useRef({ message, action, onDismiss })
  useEffect(() => {
    latest.current = { message, action, onDismiss }
  }, [message, action, onDismiss])
  const key = messageText(message)
  const scoped = !!action || !!onDismiss || !!actions?.modalErrors
  const id = scoped ? sourceId : `error:${key}`
  const actionLabel = action?.label
  const recoveryAction = useMemo(
    () =>
      actionLabel
        ? { label: actionLabel, onClick: () => latest.current.action?.onClick() }
        : undefined,
    [actionLabel],
  )
  useEffect(() => {
    if (!key || !actions) return
    actions.showToast({
      id,
      title: latest.current.message,
      status: 'error',
      onDismiss: () => latest.current.onDismiss?.(),
    })
    return () => {
      if (scoped) actions.dismissToast(id)
    }
  }, [key, id, actions, scoped])
  useEffect(() => {
    if (key) actions?.updateToast(id, { title: message, action: recoveryAction })
  }, [key, id, message, actions, recoveryAction])
  return null
}
