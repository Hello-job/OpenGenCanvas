// Adapted from EasyUI's Login (MIT). See docs/ui-components.md.
import { useId, type FormEventHandler, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { Input, SubmitButton } from '@/pages/auth/components/easyui/form'

type LoginProps = {
  email?: string
  password?: string
  disabled: boolean
  isLoading: boolean
  showForgotPassword: boolean
  socialLogin: ReactNode
  onSubmit: FormEventHandler<HTMLFormElement>
}

export function Login({
  email,
  password,
  disabled,
  isLoading,
  showForgotPassword,
  socialLogin,
  onSubmit,
}: LoginProps) {
  const emailId = useId()
  const passwordId = useId()

  return (
    <>
      <form
        method="post"
        action="/api/v1/auth/login"
        aria-busy={isLoading}
        onSubmit={onSubmit}
        className="flex flex-col gap-5"
      >
        <div className="space-y-2">
          <label htmlFor={emailId} className="block font-medium">
            邮箱
          </label>
          <Input
            id={emailId}
            name="email"
            type="email"
            autoComplete="username"
            defaultValue={email}
            disabled={disabled}
            maxLength={254}
            required
          />
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label htmlFor={passwordId} className="font-medium">
              密码
            </label>
            {showForgotPassword && (
              <Link
                to="/forgot-password"
                className="-my-1.5 inline-flex min-h-8 items-center rounded-sm text-soft hover:text-foreground"
              >
                忘记密码
              </Link>
            )}
          </div>
          <Input
            id={passwordId}
            name="password"
            type="password"
            autoComplete="current-password"
            defaultValue={password}
            disabled={disabled}
            maxLength={256}
            required
          />
        </div>
        <SubmitButton busy={isLoading} disabled={disabled} loadingText="登录中…">
          登录
        </SubmitButton>
      </form>
      {socialLogin}
    </>
  )
}
