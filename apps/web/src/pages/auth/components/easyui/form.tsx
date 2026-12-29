import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
// Adapted from EasyUI's Form and Button (MIT). See docs/ui-components.md.
import { useState, type ComponentProps, type ReactNode } from 'react'
import { ArrowRight, Eye, EyeOff, Lock, Mail } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { cn } from '@opengencanvas/ui/lib/utils'

export function Input({ type, className, disabled, ...props }: ComponentProps<'input'>) {
  const [visible, setVisible] = useState(false)
  const password = type === 'password'
  const Icon = password ? Lock : Mail

  return (
    <div className="relative flex items-center">
      <Icon
        aria-hidden="true"
        className="pointer-events-none absolute left-3 size-3.5 text-muted-foreground"
      />
      <input
        placeholder={type === 'email' ? 'name@example.com' : undefined}
        {...props}
        type={password && visible ? 'text' : type}
        disabled={disabled}
        className={cn(
          'h-10 w-full rounded-[var(--radius-control)] border border-input bg-field pr-3.5 pl-9 text-sm text-foreground outline-none placeholder:text-placeholder hover:border-border-strong focus:border-selection disabled:cursor-not-allowed disabled:opacity-60',
          password && 'pr-9',
          className,
        )}
      />
      {password && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          disabled={disabled}
          aria-label={visible ? '隐藏密码' : '显示密码'}
          onClick={() => setVisible((value) => !value)}
          className="absolute right-1"
        >
          {visible ? (
            <EyeOff aria-hidden="true" className="size-3.5" />
          ) : (
            <Eye aria-hidden="true" className="size-3.5" />
          )}
        </Button>
      )}
    </div>
  )
}

export function SubmitButton({
  busy,
  disabled,
  loadingText,
  children,
}: {
  busy: boolean
  disabled?: boolean
  loadingText: string
  children: ReactNode
}) {
  return (
    <Button
      type="submit"
      aria-busy={busy}
      disabled={busy || disabled}
      className="w-full rounded-[var(--radius-control)] bg-foreground text-background hover:bg-foreground/90 active:bg-foreground/80"
    >
      {busy && <Spinner aria-hidden="true" />}
      {busy ? loadingText : children}
      {!busy && <ArrowRight aria-hidden="true" className="size-3.5" />}
    </Button>
  )
}
