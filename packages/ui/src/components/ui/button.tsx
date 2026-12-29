import { cn } from '@opengencanvas/ui/lib/utils'
import { Button, type ButtonProps } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'

export const primaryButtonClassName =
  'primary-button flex items-center gap-2 rounded-[var(--radius-action)] bg-primary px-4 py-2.5 text-sm text-primary-foreground'

export function PrimaryButton({ className, type = 'submit', ...props }: ButtonProps) {
  return <Button type={type} className={cn(primaryButtonClassName, className)} {...props} />
}

export function IconButton({
  className,
  title,
  variant = 'ghost',
  tooltipDisabled = false,
  ...props
}: ButtonProps & { tooltipDisabled?: boolean }) {
  return (
    <Tooltip content={tooltipDisabled ? null : (title ?? props['aria-label'])} side="top">
      <Button
        variant={variant}
        size="icon"
        className={cn(
          'size-9 shrink-0 rounded-lg [&_svg]:size-3.5',
          variant === 'ghost' && 'text-foreground',
          className,
        )}
        {...props}
      />
    </Tooltip>
  )
}
