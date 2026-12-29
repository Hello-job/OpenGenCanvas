import { FieldError } from '@opengencanvas/ui/components/ui/field-error'
import { Alert } from '@opengencanvas/ui/components/ui/alert'
// Adapted from EasyUI's Sign Up (MIT) for the existing password setup link.
import { useId, useState, type FormEvent } from 'react'
import { cn } from '@opengencanvas/ui/lib/utils'
import { Input, SubmitButton } from '@/pages/auth/components/easyui/form'

const strengthBars = ['bg-destructive', 'bg-warning', 'bg-soft', 'bg-foreground']
const strengthLabels = ['弱', '弱', '一般', '良好', '强']

function passwordStrength(value: string) {
  return (
    Number(Array.from(value).length >= 12) +
    Number(/[A-Z]/.test(value)) +
    Number(/[0-9]/.test(value)) +
    Number(/[^A-Za-z0-9]/.test(value))
  )
}

export function SignUp({
  disabled,
  isLoading,
  error,
  onSubmit,
}: {
  disabled: boolean
  isLoading: boolean
  error: string
  onSubmit: (password: string) => Promise<void>
}) {
  const passwordId = useId()
  const confirmId = useId()
  const [strength, setStrength] = useState<number | null>(null)
  const [validationError, setValidationError] = useState<'password' | 'confirm'>()

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isLoading || disabled) return
    const data = new FormData(event.currentTarget)
    const password = String(data.get('password') ?? '')
    const length = Array.from(password).length
    if (length < 12 || length > 128) {
      setValidationError('password')
      return
    }
    if (password !== data.get('confirm')) {
      setValidationError('confirm')
      return
    }
    setValidationError(undefined)
    void onSubmit(password)
  }

  return (
    <form
      method="post"
      action="/api/v1/auth/reset-password"
      aria-busy={isLoading}
      className="flex flex-col gap-5"
      onInput={() => setValidationError(undefined)}
      onSubmit={handleSubmit}
    >
      <div className="space-y-2">
        <label htmlFor={passwordId} className="block font-medium">
          新密码
        </label>
        <Input
          id={passwordId}
          aria-invalid={validationError === 'password'}
          aria-describedby={validationError === 'password' ? passwordId + '-error' : undefined}
          name="password"
          type="password"
          autoComplete="new-password"
          placeholder="12–128 个字符"
          maxLength={256}
          required
          disabled={disabled || isLoading}
          onChange={(event) => {
            const { value } = event.currentTarget
            setStrength(value ? passwordStrength(value) : null)
          }}
        />
        <FieldError id={passwordId + '-error'}>
          {validationError === 'password' && '密码须为 12–128 个字符'}
        </FieldError>
        {strength !== null && (
          <div className="space-y-1">
            <meter min={0} max={4} value={strength} className="sr-only" aria-label="密码强度" />
            <div aria-hidden="true" className="flex gap-1">
              {strengthBars.map((color, index) => (
                <div
                  key={color}
                  className={cn('h-1 flex-1 rounded-full', strength > index ? color : 'bg-line')}
                />
              ))}
            </div>
            <p className="text-right text-sm text-soft">密码强度：{strengthLabels[strength]}</p>
          </div>
        )}
      </div>
      <div className="space-y-2">
        <label htmlFor={confirmId} className="block font-medium">
          确认密码
        </label>
        <Input
          id={confirmId}
          aria-invalid={validationError === 'confirm'}
          aria-describedby={validationError === 'confirm' ? confirmId + '-error' : undefined}
          name="confirm"
          type="password"
          autoComplete="new-password"
          maxLength={256}
          required
          disabled={disabled || isLoading}
        />
        <FieldError id={confirmId + '-error'}>
          {validationError === 'confirm' && '两次密码不一致'}
        </FieldError>
      </div>
      {error && <Alert>{error}</Alert>}
      <SubmitButton busy={isLoading} disabled={disabled} loadingText="保存中…">
        保存密码
      </SubmitButton>
    </form>
  )
}
