import { useRef, useState, type ReactNode } from 'react'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useReducedMotion } from 'motion/react'
import { AtSign, ChevronLeft, ChevronRight, MoreHorizontal, X } from 'lucide-react'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { cn } from '@opengencanvas/ui/lib/utils'

const actionClass =
  'pointer-events-none absolute size-8 rounded-full bg-transparent p-1 text-white opacity-0 hover:bg-transparent group-focus-within/reference:pointer-events-auto group-focus-within/reference:opacity-100 group-hover/reference:pointer-events-auto group-hover/reference:opacity-100 [&>svg]:rounded-full [&>svg]:bg-black/80 [&>svg]:size-3.5'

export function ReferenceTile({
  id,
  label,
  index,
  count,
  disabled,
  children,
  preview,
  insert,
  remove,
  move,
  focus,
  compact = false,
  thumbnailClassName,
}: {
  id: string
  label: string
  index: number
  count: number
  disabled: boolean
  children: ReactNode
  preview: ReactNode
  insert: (id: string) => void
  remove: (id: string) => void
  move: (from: number, to: number) => void
  focus?: (id: string) => void
  compact?: boolean
  thumbnailClassName?: string
}) {
  const reduce = useReducedMotion()
  const [menu, setMenu] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const restoreMenuFocus = useRef(true)
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
    disabled,
  })
  const act = (action: () => void, restore = true) => {
    restoreMenuFocus.current = restore
    setMenu(false)
    action()
  }
  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition: reduce ? undefined : transition,
      }}
      data-canvas-controls
      data-reference-sortable
      className={cn('nokey group/reference relative shrink-0', isDragging && 'z-30 opacity-70')}
    >
      <Tooltip
        disabled={isDragging || menu}
        delay={180}
        side="top"
        sideOffset={10}
        content={preview}
        className="overflow-hidden rounded-xl border border-line bg-surface p-1 shadow-panel"
      >
        <Button
          ref={trigger}
          {...attributes}
          {...listeners}
          disabled={disabled}
          pressScale={1}
          variant="ghost"
          aria-label={`排序 ${label}`}
          onDoubleClick={() => focus?.(id)}
          onContextMenu={(event) => {
            event.preventDefault()
            restoreMenuFocus.current = true
            setMenu(true)
          }}
          onKeyDown={(event) => {
            if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
              event.preventDefault()
              restoreMenuFocus.current = true
              setMenu(true)
            } else listeners?.onKeyDown?.(event)
          }}
          className={cn(
            'relative block touch-none overflow-hidden rounded-lg bg-contrast/5 p-0 text-soft hover:bg-contrast/10',
            compact ? 'size-12' : 'size-14 border border-line',
            thumbnailClassName,
          )}
        >
          {children}
          {!compact && (
            <span className="pointer-events-none absolute top-1 left-1 flex size-4.5 items-center justify-center rounded-full bg-black/70 text-sm leading-none text-white tabular-nums group-focus-within/reference:opacity-0 group-hover/reference:opacity-0">
              {label.match(/\d+$/)?.[0] ?? index + 1}
            </span>
          )}
        </Button>
      </Tooltip>
      <IconButton
        disabled={disabled}
        aria-label={`删除引用 ${label}`}
        onClick={() => remove(id)}
        className={cn(
          actionClass,
          '-top-1 -right-1',
          compact ? 'pointer-events-auto opacity-100' : '[@media(hover:none)]:hidden',
        )}
      >
        <X />
      </IconButton>
      <IconButton
        disabled={disabled}
        aria-label={`插入 ${label}`}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => insert(id)}
        className={cn(actionClass, '-right-1 -bottom-1 [@media(hover:none)]:hidden')}
      >
        <span className="flex size-5 items-center justify-center rounded-full bg-black/80">
          <AtSign />
        </span>
      </IconButton>
      <Popover.Root
        open={menu}
        onOpenChange={(open) => {
          if (open) restoreMenuFocus.current = true
          setMenu(open)
        }}
      >
        <Popover.Trigger asChild>
          <IconButton
            disabled={disabled}
            aria-label={`${label} 操作`}
            className={cn(
              'absolute -right-1 hidden size-8 rounded-full bg-black/70 text-white [@media(hover:none)]:flex',
              compact ? '-bottom-1' : '-top-1',
            )}
          >
            <MoreHorizontal />
          </IconButton>
        </Popover.Trigger>
        <Popover.Anchor asChild>
          <span className="pointer-events-none absolute inset-0" />
        </Popover.Anchor>
        <Popover.Portal>
          <Popover.Content
            onCloseAutoFocus={(event) => {
              event.preventDefault()
              if (restoreMenuFocus.current) trigger.current?.focus()
            }}
            side="top"
            sideOffset={6}
            className="z-[9999] rounded-[var(--radius-dialog)] border border-border bg-popover p-2 shadow-panel"
          >
            <Button
              variant="ghost"
              className="flex h-8 w-full gap-2 px-2"
              disabled={disabled}
              onClick={() => act(() => insert(id), false)}
            >
              <AtSign className="size-3.5" />
              插入引用
            </Button>
            {focus && (
              <Button
                variant="ghost"
                className="flex h-8 w-full gap-2 px-2"
                onClick={() => act(() => focus(id), false)}
              >
                定位节点
              </Button>
            )}
            <Button
              variant="ghost"
              className="flex h-8 w-full gap-2 px-2"
              disabled={disabled || index === 0}
              onClick={() => act(() => move(index, index - 1))}
            >
              <ChevronLeft className="size-3.5" />
              向前
            </Button>
            <Button
              variant="ghost"
              className="flex h-8 w-full gap-2 px-2"
              disabled={disabled || index === count - 1}
              onClick={() => act(() => move(index, index + 1))}
            >
              <ChevronRight className="size-3.5" />
              向后
            </Button>
            <Button
              variant="ghost"
              className="flex h-8 w-full gap-2 px-2"
              disabled={disabled}
              onClick={() => act(() => remove(id), false)}
            >
              <X className="size-3.5" />
              移除引用
            </Button>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  )
}
