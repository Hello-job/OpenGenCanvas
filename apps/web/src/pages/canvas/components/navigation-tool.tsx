import { MenuList } from '@openmera/ui/components/ui/beui/menu-list'
import { IconButton } from '@openmera/ui/components/ui/button'
import * as Popover from '@openmera/ui/components/ui/beui/popover'
import { Hand, MousePointer2 } from 'lucide-react'
import { useState } from 'react'
import { cn } from '@openmera/ui/lib/utils'

export type NavigationTool = 'move' | 'hand'

// Match the popover curve after subtracting its p-2 padding and 1px border.
const toolOptionRadius = 'rounded-[calc(var(--radius-dialog)-var(--spacing)*2-1px)]'

export function NavigationToolPicker({
  value,
  onChange,
}: {
  value: NavigationTool
  onChange: (value: NavigationTool) => void
}) {
  const [open, setOpen] = useState(false)
  const Icon = value === 'hand' ? Hand : MousePointer2
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <IconButton
          aria-label="画布操作工具"
          title={value === 'hand' ? '抓手工具 H' : '移动 V'}
          className="size-8 rounded-[var(--radius-control)] bg-contrast/10"
          tooltipDisabled={open}
        >
          <Icon size={14} />
        </IconButton>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="top"
          sideOffset={8}
          cornerRadius={24}
          collisionPadding={12}
          aria-label="画布操作工具"
          data-canvas-controls
          className="z-[75] w-44 rounded-[var(--radius-dialog)] border border-border bg-popover p-2 text-sm text-foreground"
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            document.querySelector<HTMLElement>('.canvas-workspace')?.focus({ preventScroll: true })
          }}
        >
          <fieldset aria-label="操作方式">
            <MenuList pillClassName={toolOptionRadius}>
              {(
                [
                  ['move', '移动', 'V', MousePointer2],
                  ['hand', '抓手工具', 'H', Hand],
                ] as const
              ).map(([tool, label, shortcut, ToolIcon]) => (
                <label
                  key={tool}
                  className={cn(
                    'relative flex h-8 cursor-pointer items-center gap-2 px-2 hover:bg-contrast/5 has-[:focus-visible]:ring-1 has-[:focus-visible]:ring-ring',
                    toolOptionRadius,
                    value === tool && 'bg-contrast/10',
                  )}
                >
                  <input
                    type="radio"
                    name="canvas-navigation-tool"
                    value={tool}
                    checked={value === tool}
                    className="sr-only"
                    onChange={() => onChange(tool)}
                    onClick={() => setOpen(false)}
                  />
                  <ToolIcon size={14} />
                  <span className="flex-1">{label}</span>
                  <kbd className="rounded border border-border px-1 font-[inherit] text-muted-foreground">
                    {shortcut}
                  </kbd>
                </label>
              ))}
            </MenuList>
          </fieldset>
          <Popover.Arrow className="fill-popover" width={16} height={8} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
