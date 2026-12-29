import { Input } from '@opengencanvas/ui/components/ui/input'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { PrimaryButton } from '@opengencanvas/ui/components/ui/button'
import { useHydrated } from '@tanstack/react-router'
import { useRef, useState, type FormEvent } from 'react'
import { usePanelNavigationGuard } from '@opengencanvas/ui/hooks/use-panel-navigation-guard'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { accountRequest } from '@opengencanvas/client/services/api/auth'
import { PasswordFields } from '@/components/auth/password-fields'
import { UserAvatar } from '@opengencanvas/ui/components/auth/user-avatar'
import type { User } from '@/lib/auth'
import { disableGoogleAutoSignIn } from '@opengencanvas/client/lib/auth/google-identity'

export function AccountControls({ user }: { user: User }) {
  const hydrated = useHydrated()
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const dirty = useRef(false)
  usePanelNavigationGuard(
    () => !pending.current,
    () => pending.current || dirty.current,
  )
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!hydrated || pending.current) return
    const data = new FormData(e.currentTarget)
    setError('')
    if (data.get('password') !== data.get('confirm')) {
      setError('两次密码不一致')
      return
    }
    pending.current = true
    setBusy(true)
    try {
      await accountRequest('auth/password', {
        currentPassword: data.get('currentPassword'),
        password: data.get('password'),
      })
      pending.current = false
      dirty.current = false
      disableGoogleAutoSignIn()
      window.location.assign('/login')
    } catch (error) {
      setError(error instanceof Error ? error.message : '修改失败')
      pending.current = false
      setBusy(false)
    }
  }
  return (
    <>
      <div className="mb-4 flex items-center gap-3">
        <UserAvatar userId={user.id} name={user.email} className="size-10" aria-hidden="true" />
        <p>{user.email}</p>
      </div>
      <form
        method="post"
        action="/api/v1/auth/password"
        onSubmit={submit}
        onChange={(event) => {
          const values = new FormData(event.currentTarget)
          dirty.current = ['currentPassword', 'password', 'confirm'].some(
            (key) => !!values.get(key),
          )
        }}
        className="max-w-md"
      >
        <fieldset
          disabled={!hydrated || busy}
          className="grid gap-5 [&_label]:grid [&_label]:gap-2"
        >
          <label>
            当前密码
            <Input
              name="currentPassword"
              type="password"
              autoComplete="current-password"
              required
            />
          </label>
          <PasswordFields />
        </fieldset>
        <FormError>{error}</FormError>
        <PrimaryButton className="mt-5" disabled={!hydrated || busy}>
          修改密码并重新登录
        </PrimaryButton>
      </form>
      <Button
        variant="ghost"
        className="mt-8 text-soft"
        disabled={busy}
        onClick={async () => {
          if (pending.current) return
          pending.current = true
          setBusy(true)
          try {
            await accountRequest('auth/logout', {})
            pending.current = false
            dirty.current = false
            disableGoogleAutoSignIn()
            window.location.assign('/login')
          } catch {
            pending.current = false
            setError('退出失败，请重试')
            setBusy(false)
          }
        }}
      >
        退出登录
      </Button>
    </>
  )
}
