import { ErrorToast } from '@opengencanvas/ui/components/ui/toast-provider'
import { useId, useState, type FormEvent } from 'react'
import { Link, useHydrated } from '@tanstack/react-router'
import { accountRequest } from '@opengencanvas/client/services/api/auth'
import { AccountAccessLayout } from '@/layouts/account-access-layout'
import { Input, SubmitButton } from '@/pages/auth/components/easyui/form'

export function ForgotForm() {
  const hydrated = useHydrated()
  const emailId = useId()
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [sent, setSent] = useState(false)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!hydrated || busy) return
    const data = new FormData(e.currentTarget)
    setBusy(true)
    setError('')
    try {
      await accountRequest('auth/forgot-password', { email: data.get('email') })
      setSent(true)
    } catch (error) {
      setError(error instanceof Error ? error.message : '请求失败')
    } finally {
      setBusy(false)
    }
  }
  return (
    <AccountAccessLayout title="找回密码">
      {sent ? (
        <p role="status" className="text-center leading-relaxed text-soft">
          如果该账户可用且已配置邮件服务，将收到重置链接。未收到邮件请联系管理员。
        </p>
      ) : (
        <form
          method="post"
          action="/api/v1/auth/forgot-password"
          className="flex flex-col gap-5"
          onSubmit={submit}
        >
          <div className="space-y-2">
            <label htmlFor={emailId} className="block font-medium">
              邮箱
            </label>
            <Input
              id={emailId}
              name="email"
              type="email"
              autoComplete="email"
              maxLength={254}
              disabled={!hydrated || busy}
              required
            />
          </div>
          <ErrorToast message={error} />
          <SubmitButton busy={busy} disabled={!hydrated} loadingText="发送中…">
            发送重置链接
          </SubmitButton>
        </form>
      )}
      <div className="mt-5 text-center">
        <Link
          to="/login"
          className="inline-flex min-h-8 items-center rounded-sm text-soft hover:text-foreground"
        >
          返回登录
        </Link>
      </div>
    </AccountAccessLayout>
  )
}
