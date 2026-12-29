import type { ComponentType, SVGProps } from 'react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Tooltip as TooltipLabel } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { useI18n } from '../../video-editor-context'
import { cn } from '@opengencanvas/ui/lib/utils'

export function EditIconButton({
  label,
  icon: Icon,
  active,
  disabled,
  onClick,
  className,
}: {
  label: string
  icon: ComponentType<Pick<SVGProps<SVGSVGElement>, 'className' | 'strokeWidth'>>
  active?: boolean
  disabled?: boolean
  onClick: () => void
  className?: string
}) {
  const { t } = useI18n()
  const name = t(`videoEditor.${label}`)
  return (
    <TooltipLabel content={name}>
      <Button
        variant="ghost"
        size="icon"
        aria-label={name}
        aria-pressed={active}
        disabled={disabled}
        onClick={onClick}
        className={cn(
          'size-8 shrink-0 text-muted-foreground',
          active && 'bg-secondary text-foreground',
          className,
        )}
      >
        <Icon className="size-4" strokeWidth={1.7} />
      </Button>
    </TooltipLabel>
  )
}
