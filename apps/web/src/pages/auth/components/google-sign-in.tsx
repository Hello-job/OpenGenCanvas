import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { cn } from '@opengencanvas/ui/lib/utils'
import { ErrorToast } from '@opengencanvas/ui/components/ui/toast-provider'
import { useGoogleSignIn } from '@/pages/auth/hooks/use-google-sign-in'

export function GoogleSignIn({
  mode = 'login',
  onSuccess,
  onBusyChange,
  placement = 'default',
}: {
  mode?: 'login' | 'bind' | 'one-tap'
  onSuccess?: () => void
  onBusyChange?: (busy: boolean) => void
  placement?: 'default' | 'auth-card'
}) {
  const inCard = placement === 'auth-card'
  const { button, error, busy, available, retry } = useGoogleSignIn({
    mode,
    matchAuthCard: inCard,
    onSuccess,
    onBusyChange,
  })
  const recovery = error?.action ?? { label: '重试', onClick: retry }
  const showButton = (available || !!error) && !error?.action
  return (
    <>
      {mode !== 'one-tap' && (
        <div className={cn('mt-6', !showButton && 'hidden')} aria-busy={busy}>
          {inCard && showButton && (
            <div aria-hidden="true" className="mb-6 flex items-center gap-3 text-sm text-soft">
              <span className="h-px flex-1 bg-line" />
              或
              <span className="h-px flex-1 bg-line" />
            </div>
          )}
          <div
            ref={button}
            hidden={!!error}
            className={cn(
              inCard && 'grid min-w-0 justify-items-center',
              busy && 'pointer-events-none opacity-50',
            )}
          />
          {error && !error.action && (
            <Button
              variant="outline"
              disabled={busy}
              onClick={retry}
              className={inCard ? 'w-full' : undefined}
            >
              {mode === 'bind' ? '绑定 Google 账号' : '使用 Google 登录'}
            </Button>
          )}
        </div>
      )}
      <ErrorToast message={error?.message} action={error ? recovery : undefined} />
    </>
  )
}
