import { useId, useState } from 'react'
import { Columns3, Eye, EyeOff, Filter, X } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from '@opengencanvas/ui/components/ui/beui/select'
import {
  scriptTableFields,
  type ScriptTableView,
  type ScriptTableFilter,
} from '@/pages/canvas/editor/script/table-view'

const operators = [
  { key: 'contains', label: '包含' },
  { key: 'equals', label: '等于' },
  { key: 'gt', label: '大于' },
  { key: 'lt', label: '小于' },
] as const

export function ScriptTableOptions({
  value,
  onChange,
  disabled = false,
}: {
  value: ScriptTableView
  onChange: (value: ScriptTableView) => void
  disabled?: boolean
}) {
  const [open, setOpen] = useState<'fields' | 'filters' | null>(null)
  const [field, setField] = useState<ScriptTableFilter['field']>('description')
  const [operator, setOperator] = useState<ScriptTableFilter['operator']>('contains')
  const [query, setQuery] = useState('')
  const inputId = useId()
  const hidden = new Set(value.hiddenColumns)
  const addFilter = () => {
    if (disabled || !query.trim()) return
    onChange({ ...value, filters: [...value.filters, { field, operator, value: query.trim() }] })
    setQuery('')
  }
  return (
    <div data-canvas-controls className="nodrag nopan nowheel flex items-center gap-1 text-sm">
      <Popover.Root
        open={!disabled && open === 'fields'}
        onOpenChange={(next) => setOpen(next && !disabled ? 'fields' : null)}
      >
        <Popover.Trigger asChild>
          <Button variant="ghost" size="sm" disabled={disabled}>
            <Columns3 className="size-3.5" aria-hidden="true" />
            字段
          </Button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            align="start"
            sideOffset={6}
            collisionPadding={12}
            aria-label="字段可见性"
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault()
                event.stopPropagation()
                setOpen(null)
              }
            }}
            className="z-[1400] w-64 rounded-[var(--radius-dialog)] border border-border bg-popover p-2 text-foreground shadow-panel"
          >
            <div className="mb-1 flex items-center justify-between gap-1">
              <Button
                variant="ghost"
                size="sm"
                disabled={disabled || !value.hiddenColumns.length}
                onClick={() => onChange({ ...value, hiddenColumns: [] })}
              >
                全部显示
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={disabled || scriptTableFields.every(({ key }) => hidden.has(key))}
                onClick={() =>
                  onChange({ ...value, hiddenColumns: scriptTableFields.map(({ key }) => key) })
                }
              >
                全部隐藏
              </Button>
            </div>
            <div className="tiny-scrollbar max-h-80 overflow-auto">
              {scriptTableFields.map(({ key, label }) => {
                const visible = !hidden.has(key)
                const Icon = visible ? Eye : EyeOff
                return (
                  <Button
                    key={key}
                    variant="ghost"
                    size="sm"
                    className="w-full justify-start"
                    aria-pressed={visible}
                    disabled={disabled}
                    onClick={() =>
                      onChange({
                        ...value,
                        hiddenColumns: visible
                          ? [...value.hiddenColumns, key]
                          : value.hiddenColumns.filter((column) => column !== key),
                      })
                    }
                  >
                    <Icon className="size-3.5" aria-hidden="true" />
                    {label}
                  </Button>
                )
              })}
            </div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      <Popover.Root
        open={!disabled && open === 'filters'}
        onOpenChange={(next) => setOpen(next && !disabled ? 'filters' : null)}
      >
        <Popover.Trigger asChild>
          <Button variant="ghost" size="sm" disabled={disabled}>
            <Filter className="size-3.5" aria-hidden="true" />
            筛选{value.filters.length ? ` ${value.filters.length}` : ''}
          </Button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            align="start"
            sideOffset={6}
            collisionPadding={12}
            aria-label="筛选条件"
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault()
                event.stopPropagation()
                setOpen(null)
              }
            }}
            className="z-[1400] w-90 max-w-[calc(100vw-24px)] rounded-[var(--radius-dialog)] border border-border bg-popover p-3 text-foreground shadow-panel"
          >
            {value.filters.length > 0 && (
              <div className="mb-2">
                <div className="flex justify-end">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={disabled}
                    onClick={() => onChange({ ...value, filters: [] })}
                  >
                    清空
                  </Button>
                </div>
                <ul className="tiny-scrollbar max-h-48 overflow-auto">
                  {value.filters.map((filter, index) => (
                    <li
                      key={`${index}:${filter.field}:${filter.operator}:${filter.value}`}
                      className="flex min-h-8 items-center gap-2"
                    >
                      <span className="min-w-0 flex-1 break-words">
                        {scriptTableFields.find(({ key }) => key === filter.field)?.label ??
                          filter.field}{' '}
                        {operators.find(({ key }) => key === filter.operator)?.label} {filter.value}
                      </span>
                      <Button
                        variant="ghost"
                        size="icon"
                        disabled={disabled}
                        aria-label={`移除筛选条件 ${index + 1}`}
                        onClick={() =>
                          onChange({
                            ...value,
                            filters: value.filters.filter((_, position) => position !== index),
                          })
                        }
                      >
                        <X className="size-3.5" aria-hidden="true" />
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <form
              className="space-y-2"
              onSubmit={(event) => {
                event.preventDefault()
                addFilter()
              }}
            >
              <div className="flex gap-2">
                <Select
                  value={field}
                  onValueChange={(value) => setField(value as ScriptTableFilter['field'])}
                  disabled={disabled}
                  className="flex-1"
                >
                  <SelectTrigger aria-label="筛选字段">
                    {scriptTableFields.find(({ key }) => key === field)?.label}
                  </SelectTrigger>
                  <SelectContent>
                    {scriptTableFields.map(({ key, label }) => (
                      <SelectItem key={key} value={key} label={label}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select
                  value={operator}
                  onValueChange={(next) => {
                    const match = operators.find(({ key }) => key === next)
                    if (match) setOperator(match.key)
                  }}
                  disabled={disabled}
                  className="w-28"
                >
                  <SelectTrigger aria-label="筛选运算符">
                    {operators.find(({ key }) => key === operator)?.label}
                  </SelectTrigger>
                  <SelectContent>
                    {operators.map(({ key, label }) => (
                      <SelectItem key={key} value={key} label={label}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex gap-2">
                <input
                  id={inputId}
                  aria-label="筛选值"
                  value={query}
                  disabled={disabled}
                  maxLength={4000}
                  onChange={(event) => setQuery(event.currentTarget.value)}
                  className="min-h-8 min-w-0 flex-1 rounded-lg border border-border bg-transparent px-2 py-1 text-sm outline-none focus:border-contrast/30 disabled:opacity-50"
                />
                <Button
                  type="submit"
                  variant="secondary"
                  size="sm"
                  disabled={disabled || !query.trim()}
                >
                  添加
                </Button>
              </div>
            </form>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  )
}
