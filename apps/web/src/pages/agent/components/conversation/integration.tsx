import type { ReactNode } from 'react'
import { Button, type ButtonProps } from '@openmera/ui/components/ui/beui/button/base'
import { cn } from '@openmera/ui/lib/utils'

// The source uses Ant Design only for these buttons. Keep its call sites and use
// our installed primitive instead of installing a second control library.
export function SourceButton({
  type,
  size: _size,
  icon,
  loading,
  danger,
  className,
  children,
  ...props
}: Omit<ButtonProps, 'type' | 'size'> & {
  type?: 'text'
  size?: 'small'
  icon?: ReactNode
  loading?: boolean
  danger?: boolean
}) {
  return (
    <Button
      {...props}
      variant={type === 'text' ? 'ghost' : 'outline'}
      size="sm"
      disabled={props.disabled || loading}
      className={cn(danger && 'text-warning', className)}
    >
      {icon}
      {children}
    </Button>
  )
}
export const canvasThemes = {
  dark: {
    toolbar: { itemHover: 'var(--muted)' },
    node: {
      text: 'var(--foreground)',
      muted: 'var(--muted-foreground)',
      fill: 'var(--background)',
    },
    accent: {
      primary: 'var(--foreground)',
      primarySoft: 'var(--muted)',
      danger: '#ef4444',
      onPrimary: 'var(--background)',
    },
  },
}
