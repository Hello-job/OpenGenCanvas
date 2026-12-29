import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { useState } from 'react'
import { CircleSlash2, Columns3, Grid2X2, Grip, RotateCcw, Rows3 } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { ColorWheel } from '@/components/ui/color-wheel'
import { defaultGroupColor } from '@/pages/canvas/editor/groups/policy'
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
} from '@opengencanvas/ui/components/ui/beui/select'
import type { SelectionLayout } from '@/pages/canvas/editor/selection'

export function GroupColorMenu({
  color,
  disabled,
  onChange,
}: {
  color: string
  disabled: boolean
  onChange: (color: string) => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button
          variant="ghost"
          size="sm"
          disabled={disabled}
          className="size-8 rounded-lg bg-contrast/5 p-0 text-foreground"
          aria-label="分组颜色"
        >
          <span
            className="size-5 rounded-full border border-contrast/40"
            style={{ backgroundColor: color }}
          />
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          cornerRadius="menu"
          side="bottom"
          align="start"
          sideOffset={6}
          collisionPadding={12}
          aria-label="选择分组颜色"
          data-canvas-controls
          className="z-[1200] border border-border bg-popover p-3 text-sm shadow-panel"
        >
          <div className="mb-2 flex items-center justify-between gap-1">
            <Button
              variant="ghost"
              size="sm"
              disabled={disabled || color === defaultGroupColor}
              className="gap-1.5 px-2 text-soft"
              onClick={() => onChange(defaultGroupColor)}
            >
              <RotateCcw className="size-3.5" />
              恢复默认
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={disabled}
              aria-pressed={color === 'transparent'}
              className="gap-1.5 px-2 text-soft aria-pressed:bg-contrast/10 aria-pressed:text-contrast"
              onClick={() => {
                if (color !== 'transparent') onChange('transparent')
              }}
            >
              <CircleSlash2 className="size-3.5" />
              无背景
            </Button>
          </div>
          <ColorWheel value={color} disabled={disabled} onChange={onChange} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

export function GroupArrangeMenu({
  disabled,
  onSelect,
}: {
  disabled: boolean
  onSelect: (layout: SelectionLayout) => void
}) {
  return (
    <Select
      value=""
      disabled={disabled}
      onValueChange={(value) => onSelect(value as SelectionLayout)}
    >
      <SelectTrigger
        aria-label="组内排列"
        className="h-8 w-auto gap-1 border-0 bg-contrast/5 px-2 text-foreground"
      >
        <Grip className="size-3.5" />
      </SelectTrigger>
      <SelectContent className="w-40">
        {(
          [
            ['grid', '宫格排列', Grid2X2],
            ['horizontal', '横向排列', Columns3],
            ['vertical', '纵向排列', Rows3],
          ] as const
        ).map(([value, label, Icon]) => (
          <SelectItem key={value} value={value} label={label}>
            <span className="flex items-center gap-2">
              <Icon className="size-3.5" />
              {label}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
