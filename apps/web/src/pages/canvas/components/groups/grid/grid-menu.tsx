import { MenuList } from '@opengencanvas/ui/components/ui/beui/menu-list'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { useEffect, useRef, useState, type ComponentType } from 'react'
import { ChevronDown, ChevronRight, Grid2X2 } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { cn } from '@opengencanvas/ui/lib/utils'

export function GridMenu({
  label = '宫格',
  defaultOpen = false,
  iconOnly = false,
  Icon = Grid2X2,
  disabled,
  onSelect,
}: {
  defaultOpen?: boolean
  iconOnly?: boolean
  Icon?: ComponentType<{ className?: string }>
  label?: string
  disabled?: boolean
  onSelect: (rows: number, columns: number) => void
}) {
  const [open, setOpen] = useState(defaultOpen)
  const [customOpen, setCustomOpen] = useState(false)
  const [hover, setHover] = useState([0, 0])
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const keyboard = useRef(false)
  const customTrigger = useRef<HTMLButtonElement>(null)
  const cancelClose = () => {
    if (timer.current) clearTimeout(timer.current)
  }
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )
  const leave = () => {
    if (keyboard.current) return
    cancelClose()
    timer.current = setTimeout(() => setCustomOpen(false), 180)
  }
  const select = (rows: number, columns: number) => {
    cancelClose()
    setCustomOpen(false)
    setOpen(false)
    onSelect(rows, columns)
  }
  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) setCustomOpen(false)
      }}
    >
      <Popover.Trigger asChild>
        <Button
          aria-label={label}
          disabled={disabled}
          variant="ghost"
          className={cn(
            'h-8 shrink-0 gap-1.5 rounded-lg px-2 text-sm text-foreground',
            iconOnly && 'w-8 px-0',
          )}
        >
          <Icon className="size-3.5" />
          {!iconOnly && (
            <>
              {label}
              <ChevronDown className={cn('size-3.5', open && 'rotate-180')} />
            </>
          )}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          cornerRadius="menu"
          side="bottom"
          align="start"
          sideOffset={8}
          collisionPadding={12}
          className="z-[1200] w-52 border border-border bg-popover p-2 text-sm shadow-panel"
        >
          <MenuList>
            {[2, 3, 4, 5].map((size) => (
              <Button
                key={size}
                variant="ghost"
                className="h-9 justify-start rounded-lg px-3 text-sm"
                onPointerEnter={() => setCustomOpen(false)}
                onClick={() => select(size, size)}
              >
                {size * size}宫格 ({size}×{size})
              </Button>
            ))}
            <Popover.Root open={customOpen} onOpenChange={setCustomOpen}>
              <Popover.Trigger asChild>
                <Button
                  ref={customTrigger}
                  variant="ghost"
                  className="h-9 justify-between rounded-lg px-3 text-sm"
                  onPointerEnter={(event) => {
                    if (event.pointerType === 'touch') return
                    cancelClose()
                    keyboard.current = false
                    setCustomOpen(true)
                  }}
                  onPointerLeave={leave}
                  onClick={(event) => {
                    event.preventDefault()
                    cancelClose()
                    setCustomOpen(true)
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'ArrowRight' || event.key === 'Enter' || event.key === ' ') {
                      keyboard.current = true
                      if (event.key === 'ArrowRight') {
                        event.preventDefault()
                        setCustomOpen(true)
                      }
                    }
                  }}
                >
                  自定义
                  <ChevronRight className="size-3.5" />
                </Button>
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Content
                  cornerRadius="menu"
                  side="right"
                  align="start"
                  sideOffset={6}
                  collisionPadding={12}
                  aria-label="自定义宫格"
                  onPointerEnter={cancelClose}
                  onPointerLeave={leave}
                  onOpenAutoFocus={(event) => {
                    if (!keyboard.current) event.preventDefault()
                  }}
                  onCloseAutoFocus={(event) => {
                    if (!keyboard.current) event.preventDefault()
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'ArrowLeft') {
                      event.preventDefault()
                      setCustomOpen(false)
                      customTrigger.current?.focus()
                    }
                  }}
                  className="z-[1201] border border-border bg-popover p-3 text-sm shadow-panel"
                >
                  <div className="mb-2 font-normal">自定义宫格</div>
                  <div className="grid grid-cols-5 gap-1">
                    {Array.from({ length: 25 }, (_, i) => {
                      const row = Math.floor(i / 5) + 1,
                        col = (i % 5) + 1
                      return (
                        <Button
                          key={i}
                          variant="ghost"
                          aria-label={`${row} 行 ${col} 列`}
                          className={cn(
                            'size-8 rounded-[var(--radius-control)] border p-0 text-sm',
                            row <= hover[0] && col <= hover[1]
                              ? 'border-contrast/70 bg-contrast/20'
                              : 'border-transparent bg-contrast/5',
                          )}
                          onPointerMove={() => setHover([row, col])}
                          onFocus={() => setHover([row, col])}
                          onClick={() => select(row, col)}
                        />
                      )
                    })}
                  </div>
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
          </MenuList>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
