import { useMemo, useState } from 'react'
import type { components } from '@opengencanvas/contracts'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Checkbox } from '@opengencanvas/ui/components/ui/beui/checkbox'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@opengencanvas/ui/components/ui/beui/tabs'
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@opengencanvas/ui/components/ui/beui/select'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { Input } from '@opengencanvas/ui/components/ui/input'
import type {
  PermissionChoice,
  PermissionIdentity,
} from '@/pages/integrations/hooks/use-feishu-permissions'

type Catalog = components['schemas']['FeishuPermissionCatalog']
const pageSize = 20

export function FeishuPermissionPicker({
  catalog,
  selected,
  granted,
  disabled,
  dirty,
  busy,
  onChange,
  onReset,
  onSave,
}: {
  catalog: Catalog
  selected: PermissionChoice
  granted: string[]
  disabled: boolean
  dirty: boolean
  busy: boolean
  onChange: (identity: PermissionIdentity, scopes: string[]) => void
  onReset: () => void
  onSave: () => void
}) {
  const [identity, setIdentity] = useState<PermissionIdentity>('user')
  const [query, setQuery] = useState('')
  const [business, setBusiness] = useState('*')
  const [page, setPage] = useState(0)
  const entries = useMemo(
    () => catalog.entries.filter((entry) => entry.identities.includes(identity)),
    [catalog, identity],
  )
  const businesses = useMemo(
    () =>
      Array.from(
        new Map(
          entries.map((entry) => [
            entry.business || '__uncategorized__',
            entry.businessName || '其他',
          ]),
        ),
      ),
    [entries],
  )
  const filtered = useMemo(
    () =>
      entries.filter(
        (entry) =>
          (business === '*' || (entry.business || '__uncategorized__') === business) &&
          `${entry.label} ${entry.scope} ${entry.businessName}`
            .toLowerCase()
            .includes(query.trim().toLowerCase()),
      ),
    [entries, query, business],
  )
  const available = filtered.filter((entry) => !entry.offline).map((entry) => entry.scope)
  const chosen = new Set(selected[identity])
  const allChecked = available.length > 0 && available.every((scope) => chosen.has(scope))
  const partiallyChecked = available.some((scope) => chosen.has(scope)) && !allChecked
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const currentPage = Math.min(page, pages - 1)
  const visible = filtered.slice(currentPage * pageSize, (currentPage + 1) * pageSize)
  return (
    <Tabs
      value={identity}
      variant="segment"
      onValueChange={(next) => {
        setIdentity(next === 'tenant' ? 'tenant' : 'user')
        setBusiness('*')
        setPage(0)
      }}
    >
      <TabsList aria-label="权限身份">
        <TabsTrigger value="user">用户身份</TabsTrigger>
        <TabsTrigger value="tenant">应用身份</TabsTrigger>
      </TabsList>
      <TabsContent value={identity} className="mt-3 flex flex-col gap-3">
        <Input
          aria-label="搜索飞书权限"
          placeholder="搜索飞书权限"
          value={query}
          maxLength={128}
          onChange={(event) => {
            setQuery(event.target.value)
            setPage(0)
          }}
        />
        <Select
          value={business}
          onValueChange={(next) => {
            setBusiness(next)
            setPage(0)
          }}
        >
          <SelectTrigger aria-label="权限分类">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="*">全部分类</SelectItem>
            {businesses.map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <fieldset
          disabled={disabled}
          className="flex min-w-0 flex-col gap-2 [&_label]:flex-row! [&_label]:gap-3!"
        >
          <legend className="sr-only">飞书权限</legend>
          <div className="flex items-center justify-between gap-3">
            <Checkbox
              label="全选"
              checked={allChecked}
              indeterminate={partiallyChecked}
              disabled={disabled || available.length === 0}
              className="min-h-8 [&_button]:size-8 [&_svg]:size-3.5"
              onCheckedChange={(checked) => {
                const next = new Set(selected[identity])
                for (const scope of available) {
                  if (checked) next.add(scope)
                  else next.delete(scope)
                }
                onChange(identity, [...next])
              }}
            />
            <span className="text-soft">已选 {selected[identity].length}</span>
          </div>
          <div className="flex max-h-80 flex-col gap-2 overflow-y-auto pr-1">
            {visible.map((entry) => (
              <Tooltip
                key={entry.scope}
                content={`${entry.scope}${entry.historical ? ' · 历史版本' : ''}`}
              >
                <div className="flex items-center justify-between gap-3">
                  <Checkbox
                    label={entry.label}
                    checked={chosen.has(entry.scope)}
                    disabled={disabled || (entry.offline && !chosen.has(entry.scope))}
                    className="min-h-8 min-w-0 [&_button]:size-8 [&_svg]:size-3.5 [&>span]:min-w-0 [&>span>span]:truncate"
                    onCheckedChange={(checked) =>
                      onChange(
                        identity,
                        checked
                          ? [...selected[identity], entry.scope]
                          : selected[identity].filter((scope) => scope !== entry.scope),
                      )
                    }
                  />
                  <span className="shrink-0 text-soft">
                    {entry.offline
                      ? '已下线'
                      : identity === 'tenant'
                        ? '应用开通'
                        : granted.includes(entry.scope)
                          ? '已授权'
                          : '未授权'}
                  </span>
                </div>
              </Tooltip>
            ))}
          </div>
        </fieldset>
        <div className="flex items-center justify-between gap-3">
          <span className="text-soft">{filtered.length} 项</span>
          <div className="flex items-center gap-2">
            <Button
              size="icon"
              variant="ghost"
              aria-label="上一页权限"
              disabled={currentPage === 0}
              onClick={() => setPage(currentPage - 1)}
            >
              <ChevronLeft className="size-3.5" />
            </Button>
            <span>
              {currentPage + 1} / {pages}
            </span>
            <Button
              size="icon"
              variant="ghost"
              aria-label="下一页权限"
              disabled={currentPage + 1 >= pages}
              onClick={() => setPage(currentPage + 1)}
            >
              <ChevronRight className="size-3.5" />
            </Button>
          </div>
        </div>
        {dirty && (
          <div className="flex justify-end gap-2">
            <Button variant="ghost" disabled={disabled} onClick={onReset}>
              撤销
            </Button>
            <Button variant="secondary" disabled={disabled} onClick={onSave}>
              {busy ? '保存中…' : '保存选择'}
            </Button>
          </div>
        )}
      </TabsContent>
    </Tabs>
  )
}
