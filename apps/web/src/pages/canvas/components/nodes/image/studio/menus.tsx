import * as Context from '@radix-ui/react-context-menu'
import * as Menu from '@radix-ui/react-dropdown-menu'
import { cn } from '@opengencanvas/ui/lib/utils'
import type { ComponentProps } from 'react'
export const ContextMenu = Context.Root,
  ContextMenuTrigger = Context.Trigger,
  ContextMenuSeparator = Context.Separator
export function ContextMenuItem(p: ComponentProps<typeof Context.Item>) {
  return (
    <Context.Item
      {...p}
      className={cn(
        'min-h-8 cursor-pointer rounded-control px-2 py-1 text-sm outline-none focus:bg-muted',
        p.className,
      )}
    />
  )
}
const surface = 'z-[160] min-w-32 rounded-control border border-line bg-popover p-1 text-foreground'
export function ContextMenuContent(p: ComponentProps<typeof Context.Content>) {
  return (
    <Context.Portal>
      <Context.Content {...p} className={cn(surface, p.className)} />
    </Context.Portal>
  )
}
export const DropdownMenu = Menu.Root,
  DropdownMenuRadioGroup = Menu.RadioGroup,
  DropdownMenuRadioItem = Menu.RadioItem,
  DropdownMenuTrigger = Menu.Trigger
export function DropdownMenuContent(p: ComponentProps<typeof Menu.Content>) {
  return (
    <Menu.Portal>
      <Menu.Content {...p} className={cn(surface, p.className)} />
    </Menu.Portal>
  )
}
