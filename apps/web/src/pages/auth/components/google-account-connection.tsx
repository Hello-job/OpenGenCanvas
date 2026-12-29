import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { GoogleSignIn } from '@/pages/auth/components/google-sign-in'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { getGoogleLink, unlinkGoogle, type GoogleLink } from '@/services/api/google-auth'
import { disableGoogleAutoSignIn } from '@opengencanvas/client/lib/auth/google-identity'
import { usePanelNavigationGuard } from '@opengencanvas/ui/hooks/use-panel-navigation-guard'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'

export function GoogleAccountConnection() {
  const confirmAction = useAppConfirmation()
  const [link, setLink] = useState<GoogleLink | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const mounted = useRef(true)
  usePanelNavigationGuard(
    () => !pending.current,
    () => pending.current,
  )
  const load = useCallback(async () => {
    setError('')
    try {
      const value = await getGoogleLink()
      if (mounted.current) setLink(value)
    } catch (cause) {
      if (mounted.current) setError(cause instanceof Error ? cause.message : '读取失败')
    }
  }, [])
  useEffect(() => {
    mounted.current = true
    void load()
    return () => {
      mounted.current = false
    }
  }, [load])
  if (!link && !error) return null
  if (link && !link.configured && !link.email) return null
  return (
    <section className="mt-8 max-w-md border-t border-line pt-6">
      <h3 className="mb-4 text-sm font-medium">Google 账号</h3>
      {link?.email ? (
        <>
          <p className="mb-4 text-sm">{link.email}</p>
          <Button
            variant="outline"
            disabled={busy}
            onClick={async () => {
              if (
                pending.current ||
                !(await confirmAction({
                  title: '解除 Google 账号绑定？',
                  confirmLabel: '解除绑定并重新登录',
                  destructive: true,
                }))
              )
                return
              pending.current = true
              setBusy(true)
              setError('')
              try {
                await unlinkGoogle()
                disableGoogleAutoSignIn()
                window.location.assign('/login')
              } catch (cause) {
                setError(cause instanceof Error ? cause.message : '解除绑定失败')
                pending.current = false
                setBusy(false)
              }
            }}
          >
            解除绑定并重新登录
          </Button>
        </>
      ) : link?.configured ? (
        <GoogleSignIn
          mode="bind"
          onSuccess={() => void load()}
          onBusyChange={(value) => {
            pending.current = value
            setBusy(value)
          }}
        />
      ) : null}
      <FormError>{error}</FormError>
      {!link && error && (
        <Button variant="ghost" onClick={() => void load()}>
          重试
        </Button>
      )}
    </section>
  )
}
