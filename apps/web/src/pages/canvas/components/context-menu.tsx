import type { ReactNode } from 'react'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { cn } from '@opengencanvas/ui/lib/utils'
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
  canvasActions = false,
  label,
  close,
  children,
  onPointerEnter,
  onPointerLeave,
  onBlur,
}: {
  menu: MenuPosition
  canvasActions?: boolean
  label: string
  close: () => void
  children: ReactNode
  onPointerEnter?: () => void
  onPointerLeave?: (event: React.PointerEvent<HTMLDivElement>) => void
  onBlur?: (event: React.FocusEvent<HTMLDivElement>) => void
}) {
  const compact = canvasActions || menu.kind === 'add'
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
        reveal={compact ? 'fade' : 'morph'}
        portalClassName={
          compact
            ? cn(
                'rounded-[var(--radius-navigation)] shadow-canvas-menu',
                menu.toolbar && 'canvas-dock-menu',
              )
            : undefined
        }
        focusOnOpen={menu.focusOnOpen ?? (compact && !menu.source && !menu.target ? 'menu' : true)}
        onPointerEnter={onPointerEnter}
        onPointerLeave={onPointerLeave}
        onBlur={onBlur}
        className={cn(
          'canvas-context-menu max-h-[calc(100dvh-16px)] max-w-[calc(100vw-16px)] min-w-0 overflow-y-auto border',
          compact
            ? 'rounded-[var(--radius-navigation)] bg-canvas-menu p-1 font-canvas-menu text-[13px] text-contrast antialiased'
            : 'w-44 border-border bg-popover p-2 text-sm',
          canvasActions && 'flex w-[200px] flex-col gap-0.5 border-line [&>*]:shrink-0',
          menu.kind === 'add' && 'w-[220px] border-0 inset-ring inset-ring-line',
        )}
      >
        {children}
      </ContextMenuContent>
    </ContextMenu>
  )
}

export function MenuItem({
  children,
  compact = false,
  shortcut,
  disabled,
  title,
  onClick,
}: {
  children: ReactNode
  compact?: boolean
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
          animatedHighlight={!compact}
          textValue={typeof children === 'string' ? children : undefined}
          className={cn(
            'min-h-8 justify-between gap-3 rounded-[var(--radius-control)] px-2 py-1.5',
            compact
              ? 'h-8 text-[13px] leading-5 font-normal text-contrast hover:bg-contrast/5 focus-visible:bg-contrast/5 disabled:text-contrast/30 disabled:opacity-100'
              : 'text-sm text-foreground disabled:text-muted-foreground',
          )}
        >
          <span className="flex items-center gap-2">{children}</span>
          {shortcut && (
            <ContextMenuShortcut
              className={
                compact ? 'pl-0 text-xs leading-5 font-normal text-contrast/60' : 'text-sm'
              }
            >
              {shortcut}
            </ContextMenuShortcut>
          )}
        </ContextMenuItem>
      </span>
    </Tooltip>
  )
}

export function MenuDivider({ compact = false }: { compact?: boolean }) {
  return (
    <ContextMenuSeparator
      className={compact ? 'mx-2 my-0.5 bg-line' : 'mx-2 my-1 bg-surface-hover'}
    />
  )
}
