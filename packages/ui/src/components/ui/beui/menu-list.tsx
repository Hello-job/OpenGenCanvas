import { Children, isValidElement, type ComponentProps, type ReactNode } from 'react'
import { SharedLayoutBg } from '@opengencanvas/ui/components/ui/beui/shared-layout-bg'
import { cn } from '@opengencanvas/ui/lib/utils'

// Wrap rows without changing their buttons, labels, radio inputs or business callbacks.
export function MenuList({
  children,
  className,
  pillClassName,
  ...props
}: Omit<ComponentProps<typeof SharedLayoutBg>, 'children'> & { children: ReactNode }) {
  return (
    <SharedLayoutBg
      {...props}
      inset={0}
      pillClassName={cn('rounded-[var(--radius-control)] bg-accent', pillClassName)}
      className={cn(
        '[&_button:enabled:hover]:bg-transparent [&_label:hover]:bg-transparent',
        className,
      )}
    >
      {Children.toArray(children).map((child, index) => (
        <div key={isValidElement(child) ? (child.key ?? index) : index} className="flex flex-col">
          {child}
        </div>
      ))}
    </SharedLayoutBg>
  )
}
