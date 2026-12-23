import { useState } from 'react'
import { Ellipsis, type LucideIcon } from 'lucide-react'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import { MenuList } from '@openmera/ui/components/ui/beui/menu-list'
import * as Popover from '@openmera/ui/components/ui/beui/popover'

type Action = {
  label: string
  icon: LucideIcon
  disabled?: boolean
  onSelect: () => void
}

export function AdminActions({
  label,
  disabled,
  actions,
}: {
  label: string
  disabled?: boolean
  actions: Action[]
}) {
  const [open, setOpen] = useState(false)
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button variant="ghost" size="icon" aria-label={label} disabled={disabled}>
          <Ellipsis className="size-3.5" aria-hidden />
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={6}
          collisionPadding={12}
          aria-label={label}
          className="z-50 w-40 rounded-[var(--radius-dialog)] border border-border bg-popover p-2 text-foreground shadow-panel"
        >
          <MenuList>
            {actions.map(
              ({ label: actionLabel, icon: Icon, disabled: actionDisabled, onSelect }) => (
                <Button
                  key={actionLabel}
                  variant="ghost"
                  size="sm"
                  className="w-full justify-start"
                  disabled={actionDisabled}
                  onClick={() => {
                    setOpen(false)
                    onSelect()
                  }}
                >
                  <Icon className="size-3.5" aria-hidden />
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
