import { ErrorToast } from '@opengencanvas/ui/components/ui/toast-provider'
import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { accountRequest } from '@opengencanvas/client/services/api/auth'
import { AccountAccessLayout } from '@/layouts/account-access-layout'
import { SignUp } from '@/pages/auth/components/easyui/sign-up'

export function ResetForm() {
  const [token, setToken] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [done, setDone] = useState(false)
  useEffect(() => {
    const value = new URLSearchParams(window.location.hash.slice(1)).get('token')
    if (value) {
      setToken(value)
      window.history.replaceState(null, '', '/reset-password')
    }
  }, [])
  async function submit(password: string) {
    if (!token || busy) return
    setError('')
    setBusy(true)
    try {
      await accountRequest('auth/reset-password', { token, password })
      setToken('')
      setDone(true)
    } catch (error) {
      setError(error instanceof Error ? error.message : '设置失败')
    } finally {
      setBusy(false)
    }
  }
  return (
    <AccountAccessLayout title="设置密码">
      {done ? (
        <>
          <p role="status" className="text-center text-soft">
            密码已更新
          </p>
          <Link
            to="/login"
            className="mt-5 inline-flex min-h-10 w-full items-center justify-center rounded-[var(--radius-control)] bg-foreground font-medium text-background hover:bg-foreground/90 active:bg-foreground/80"
          >
            前往登录
          </Link>
        </>
      ) : (
        <>
          <ErrorToast message={error} />
          <SignUp
            disabled={!token}
            isLoading={busy}
            error={!token ? '请从有效的设置密码链接打开此页面' : ''}
            onSubmit={submit}
          />
        </>
      )}
    </AccountAccessLayout>
  )
}
