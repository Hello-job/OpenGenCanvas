import { loginDestination } from '@opengencanvas/client/lib/auth/login-redirect'
import { useEffect, useState, type FormEvent } from 'react'
import { useHydrated } from '@tanstack/react-router'
import { accountRequest } from '@opengencanvas/client/services/api/auth'
import { AccountAccessLayout } from '@/layouts/account-access-layout'
import { GoogleSignIn } from '@/pages/auth/components/google-sign-in'
import { Login } from '@/pages/auth/components/easyui/login'
import { ErrorToast } from '@opengencanvas/ui/components/ui/toast-provider'
import { signInError } from '@/lib/auth/sign-in-error'
import { getAuthOptions } from '@/services/api/google-auth'

export function LoginForm({ returnTo }: { returnTo?: string }) {
  const hydrated = useHydrated()
  const [error, setError] = useState<ReturnType<typeof signInError>>(),
    [busy, setBusy] = useState(false),
    [mail, setMail] = useState(false)
  useEffect(() => {
    const abort = new AbortController()
    getAuthOptions(abort.signal)
      .then((options) => {
        if (!abort.signal.aborted) setMail(options.passwordResetByEmail)
      })
      .catch(() => {})
    return () => abort.abort()
  }, [])
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!hydrated || busy) return
    const data = new FormData(e.currentTarget)
    setBusy(true)
    setError(undefined)
    try {
      await accountRequest('auth/login', {
        email: data.get('email'),
        password: data.get('password'),
      })
      window.location.assign(loginDestination(returnTo))
    } catch (error) {
      setError(signInError(error, '邮箱登录'))
      setBusy(false)
    }
  }
  return (
    <AccountAccessLayout title="登录" hideTitle>
      <Login
        email={import.meta.env.DEV ? 'admin@localhost' : undefined}
        password={import.meta.env.DEV ? '123456123456' : undefined}
        disabled={!hydrated || busy}
        isLoading={busy}
        showForgotPassword={mail}
        socialLogin={
          <GoogleSignIn
            placement="auth-card"
            onSuccess={() => window.location.assign(loginDestination(returnTo))}
          />
        }
        onSubmit={submit}
      />
      <ErrorToast message={error?.message} action={error?.action} />
    </AccountAccessLayout>
  )
}
