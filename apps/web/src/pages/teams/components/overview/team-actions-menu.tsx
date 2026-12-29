import { useState } from 'react'
import { Ellipsis } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { MenuList } from '@opengencanvas/ui/components/ui/beui/menu-list'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'

export function TeamActionsMenu({
  label,
  disabled,
  actions,
}: {
  label: string
  disabled: boolean
  actions: { label: string; onSelect: () => void }[]
}) {
  const [open, setOpen] = useState(false)
  if (!actions.length) return null
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button variant="ghost" size="icon" aria-label={label} disabled={disabled}>
          <Ellipsis className="size-3.5" aria-hidden />
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          cornerRadius="menu"
          align="end"
          sideOffset={6}
          collisionPadding={12}
          aria-label={label}
          className="z-50 w-40 border border-border bg-popover p-2 text-foreground shadow-panel"
        >
          <MenuList>
            {actions.map((action) => (
              <Button
                key={action.label}
                variant="ghost"
                size="sm"
                className="w-full justify-start"
                onClick={() => {
                  setOpen(false)
                  action.onSelect()
                }}
              >
                {action.label}
              </Button>
            ))}
          </MenuList>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
