import { useState } from 'react'
import { Ellipsis, type LucideIcon } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { MenuList } from '@opengencanvas/ui/components/ui/beui/menu-list'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'

type Action = {
  label: string
  icon: LucideIcon
  destructive?: boolean
  disabled?: boolean
  onSelect: () => void
}

export function AdminActions({
  label,
  disabled,
  actions,
  triggerIcon: TriggerIcon,
}: {
  label: string
  disabled?: boolean
  triggerIcon?: LucideIcon
  actions: Action[]
}) {
  const [open, setOpen] = useState(false)
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        {TriggerIcon ? (
          <Button variant="primary" size="sm" disabled={disabled}>
            <TriggerIcon className="size-4" aria-hidden />
            {label}
          </Button>
        ) : (
          <Button variant="ghost" size="icon" aria-label={label} disabled={disabled}>
            <Ellipsis className="size-4" aria-hidden />
          </Button>
        )}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          cornerRadius="menu"
          align="end"
          sideOffset={6}
          collisionPadding={12}
          aria-label={label}
          className="z-50 max-h-(--radix-popover-content-available-height) w-max max-w-[90vw] min-w-44 overflow-auto border border-border bg-popover p-1.5 text-foreground shadow-dropdown"
        >
          <MenuList className="admin-actions">
            {actions.map(
              ({
                label: actionLabel,
                icon: Icon,
                destructive,
                disabled: actionDisabled,
                onSelect,
              }) => (
                <Button
                  key={actionLabel}
                  variant="ghost"
                  size="sm"
                  className="admin-action w-full justify-start gap-2.5 px-2.5"
                  data-destructive={destructive || undefined}
                  disabled={actionDisabled}
                  onClick={() => {
                    setOpen(false)
                    onSelect()
                  }}
                >
                  <Icon className="size-4" aria-hidden />
                  {actionLabel}
                </Button>
              ),
            )}
          </MenuList>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
