import { useState, type ReactNode } from 'react'
import {
  Columns2,
  Grid2X2,
  LayoutGrid,
  List,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { Checkbox } from '@opengencanvas/ui/components/ui/beui/checkbox'
import { InlineSlider } from '@/components/ui/beui/range-slider-inline'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { cn } from '@opengencanvas/ui/lib/utils'

export type CreationLayout = 'rows' | 'original' | 'square'

export function CreationToolbar({
  tabs,
  search,
  onSearch,
  searchLabel,
  layout,
  onLayout,
  size,
  onSize,
  showInfo,
  onShowInfo,
  filters,
  onNew,
  disabled,
  layoutControls = true,
  onRefresh,
  refreshing = false,
}: {
  tabs: ReactNode
  search?: string
  onSearch?: (value: string) => void
  searchLabel?: string
  layout: CreationLayout
  onLayout: (value: CreationLayout) => void
  size: number
  onSize: (value: number) => void
  showInfo: boolean
  onShowInfo: (value: boolean) => void
  filters?: ReactNode
  onNew?: () => void
  disabled: boolean
  layoutControls?: boolean
  onRefresh?: () => void
  refreshing?: boolean
}) {
  const [searchOpen, setSearchOpen] = useState(false)
  return (
    <header className="flex shrink-0 flex-wrap items-center gap-2 px-4 py-4">
      {tabs}
      <div className="ml-auto flex shrink-0 items-center gap-2">
        {onSearch && layoutControls && (
          <Popover.Root>
            <Popover.Trigger asChild>
              <Button
                variant="secondary"
                size="sm"
                aria-label="布局"
                className="h-8 gap-2 rounded-lg border-transparent bg-contrast/5 px-3"
              >
                <LayoutGrid className="size-3.5" />
                <span className="hidden xl:inline">布局</span>
              </Button>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                align="end"
                sideOffset={8}
                collisionPadding={12}
                aria-label="作品布局"
                className="z-50 w-64 space-y-4 rounded-[var(--radius-dialog)] border border-border bg-popover p-4 text-sm shadow-panel"
              >
                <span className="block text-soft">作品布局</span>
                <div
                  role="group"
                  aria-label="作品布局"
                  className="flex rounded-lg border border-line p-1"
                >
                  {(
                    [
                      ['rows', '行', List],
                      ['original', '原始', Columns2],
                      ['square', '正方形', Grid2X2],
                    ] as const
                  ).map(([value, label, Icon]) => (
                    <Button
                      key={value}
                      variant="ghost"
                      aria-pressed={layout === value}
                      className={cn(
                        'h-14 flex-1 flex-col gap-1 rounded-[var(--radius-control)] px-2',
                        layout === value && 'bg-nav-active',
                      )}
                      onClick={() => onLayout(value)}
                    >
                      <Icon className="size-3.5" />
                      {label}
                    </Button>
                  ))}
                </div>
                <InlineSlider
                  label="尺寸"
                  min={0}
                  max={2}
                  step={1}
                  value={size}
                  onValueChange={onSize}
                  format={(value) => ['小', '中', '大'][value]}
                />
                <Checkbox
                  checked={showInfo}
                  onCheckedChange={(value) => onShowInfo(value === true)}
                  label="名称与状态"
                />
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        )}
        {filters && (
          <Popover.Root>
            <Popover.Trigger asChild>
              <Button
                variant="secondary"
                size="sm"
                aria-label="筛选作品"
                className="h-8 gap-2 rounded-lg border-transparent bg-contrast/5 px-3"
              >
                <SlidersHorizontal className="size-3.5" />
                <span className="hidden xl:inline">筛选</span>
              </Button>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                align="end"
                sideOffset={8}
                collisionPadding={12}
                aria-label="筛选作品"
                className="z-50 w-60 space-y-4 rounded-[var(--radius-dialog)] border border-border bg-popover p-4 text-sm shadow-panel"
              >
                {filters}
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        )}
        {onSearch && (
          <Tooltip content={searchLabel ?? '搜索作品'}>
            <IconButton
              aria-label={searchLabel ?? '搜索作品'}
              aria-expanded={searchOpen}
              onClick={() => setSearchOpen((open) => !open)}
              className="size-8 rounded-lg bg-contrast/5"
            >
              <Search />
            </IconButton>
          </Tooltip>
        )}
        {onRefresh && (
          <Tooltip content="刷新作品">
            <IconButton
              aria-label="刷新作品"
              disabled={refreshing}
              onClick={onRefresh}
              className="size-8 rounded-lg bg-contrast/5"
            >
              <RefreshCw className={refreshing ? 'animate-spin motion-reduce:animate-none' : ''} />
            </IconButton>
          </Tooltip>
        )}
        {onNew && (
          <Tooltip content="新建创作">
            <IconButton
              aria-label="新建创作"
              disabled={disabled}
              onClick={onNew}
              className="size-8 rounded-lg bg-contrast/5"
            >
              <Plus />
            </IconButton>
          </Tooltip>
        )}
      </div>
      {onSearch && (searchOpen || !!search) && (
        <div className="relative flex w-full items-center gap-2">
          <Search className="pointer-events-none absolute left-3 size-3.5 text-soft" />
          <Input
            aria-label={searchLabel ?? '搜索作品'}
            placeholder={searchLabel ?? '搜索作品'}
            value={search}
            onChange={(event) => onSearch(event.target.value)}
            className="h-9 pl-9"
          />
          <IconButton
            aria-label="关闭搜索"
            onClick={() => {
              onSearch('')
              setSearchOpen(false)
            }}
          >
            <X />
          </IconButton>
        </div>
      )}
    </header>
  )
}
