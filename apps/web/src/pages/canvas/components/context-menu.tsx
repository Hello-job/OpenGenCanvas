import type { ReactNode } from 'react'
import { Tooltip } from '@openmera/ui/components/ui/beui/tooltip'
import { cn } from '@openmera/ui/lib/utils'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
} from '@/components/ui/beui/context-menu'

export type MenuPosition = {
  x: number
  y: number
  kind: 'canvas' | 'node' | 'edge' | 'add'
  id?: string
  source?: string
  target?: string
  toolbar?: boolean
  focusOnOpen?: boolean
}
export function CanvasMenu({
  menu,
  label,
  close,
  children,
  onPointerEnter,
  onPointerLeave,
  onBlur,
}: {
  menu: MenuPosition
  label: string
  close: () => void
  children: ReactNode
  onPointerEnter?: () => void
  onPointerLeave?: () => void
  onBlur?: (event: React.FocusEvent<HTMLDivElement>) => void
}) {
  return (
    <ContextMenu
      open
      position={menu}
      onOpenChange={(open) => {
        if (!open) {
          close()
          document.querySelector<HTMLElement>('.canvas-workspace')?.focus({ preventScroll: true })
        }
      }}
    >
      <ContextMenuContent
        ariaLabel={label}
        side={menu.toolbar ? 'top' : 'bottom'}
        cornerRadius={24}
        focusOnOpen={menu.focusOnOpen ?? true}
        onPointerEnter={onPointerEnter}
        onPointerLeave={onPointerLeave}
        onBlur={onBlur}
        className={cn(
          'canvas-context-menu max-h-[calc(100dvh-16px)] max-w-[calc(100vw-16px)] min-w-0 overflow-y-auto rounded-[var(--radius-dialog)] border border-border p-2 text-sm',
          menu.kind === 'add' ? 'w-48 bg-popover' : 'w-44 bg-popover',
        )}
      >
        {children}
      </ContextMenuContent>
    </ContextMenu>
  )
}

export function MenuItem({
  children,
  shortcut,
  disabled,
  title,
  onClick,
}: {
  children: ReactNode
  shortcut?: string
  disabled?: boolean
  title?: string
  onClick?: () => void
}) {
  return (
    <Tooltip content={title ?? null}>
      <span className="block">
        <ContextMenuItem
          disabled={disabled}
          onSelect={onClick}
          closeOnSelect={false}
          className="min-h-8 justify-between gap-3 rounded-[var(--radius-control)] px-2 py-1.5 text-sm text-foreground disabled:text-muted-foreground"
        >
          <span className="flex items-center gap-2">{children}</span>
          {shortcut && <ContextMenuShortcut className="text-sm">{shortcut}</ContextMenuShortcut>}
        </ContextMenuItem>
      </span>
    </Tooltip>
  )
}

export function MenuDivider() {
  return <ContextMenuSeparator className="mx-2 my-1 bg-surface-hover" />
}
