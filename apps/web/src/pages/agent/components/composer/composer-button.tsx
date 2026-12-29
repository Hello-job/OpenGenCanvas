import type { ButtonProps } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { cn } from '@opengencanvas/ui/lib/utils'

export function ComposerButton({ home, className, ...props }: ButtonProps & { home?: boolean }) {
  return (
    <IconButton
      {...props}
      size="sm"
      tooltipDisabled={props['aria-expanded'] === true}
      className={cn(
        'h-8 w-auto hover:bg-contrast/5 aria-expanded:bg-accent aria-expanded:text-foreground',
        home
          ? 'gap-1.5 px-1 whitespace-nowrap text-soft min-[360px]:px-2'
          : 'gap-1 rounded-full px-3 font-medium text-muted-foreground @max-[232px]/composer:w-8 @max-[232px]/composer:px-0 [&_svg]:size-4 @max-[232px]/composer:[&_svg]:size-4.5',
        className,
      )}
    />
  )
}
