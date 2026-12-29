import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { dedicatedImageTools } from '@/lib/image-tool/dedicated-tools'
import { useDeferredValue, useState } from 'react'
import { Check, Expand, Image } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import type { ImageTemplate } from '@opengencanvas/client/types/image-creations'
import { cn } from '@opengencanvas/ui/lib/utils'

import { templateCategories as categories } from '@opengencanvas/client/lib/image-creations/templates'
export function TemplateGallery({
  templates,
  selected,
  disabled,
  loading,
  error,
  search,
  onSelect,
  onExamples,
  onReload,
  sidebar = false,
  replicaActions = false,
  category: selectedCategory,
  onCategoryChange,
}: {
  templates: ImageTemplate[]
  selected?: string
  disabled: boolean
  loading: boolean
  error?: string
  search: string
  onSelect: (template: ImageTemplate) => void
  onExamples: (template: ImageTemplate) => void
  onReload: () => void
  replicaActions?: boolean
  sidebar?: boolean
  category?: string
  onCategoryChange?: (category: string) => void
}) {
  const [localCategory, setLocalCategory] = useState('all')
  const category = selectedCategory ?? localCategory
  const query = useDeferredValue(search).trim().toLowerCase()
  const items = templates.filter(
    (item) =>
      !dedicatedImageTools.some((tool) => tool.id === item.id) &&
      (category === 'all' || item.category === category) &&
      item.name.toLowerCase().includes(query),
  )
  return (
    <section
      aria-label="模板广场"
      className={cn(
        'p-4 text-sm',
        sidebar ? 'flex h-full min-h-0 flex-col gap-4 sm:flex-row' : 'space-y-5',
      )}
    >
      <div
        className={cn(
          'flex shrink-0 gap-1',
          sidebar
            ? 'flex-wrap sm:w-40 sm:flex-col sm:items-stretch sm:overflow-y-auto sm:border-r sm:border-line sm:pr-4'
            : 'flex-wrap border-b border-line pb-2',
        )}
        role="group"
        aria-label="模板分类"
      >
        {categories.map(([id, label]) => (
          <Button
            key={id}
            variant="ghost"
            size="sm"
            aria-pressed={category === id}
            className={cn(
              sidebar
                ? 'justify-start rounded-lg px-3'
                : 'rounded-none border-b border-transparent px-3',
              category === id &&
                (sidebar
                  ? 'bg-nav-active text-nav-active-foreground'
                  : 'border-foreground text-foreground'),
            )}
            onClick={() => {
              setLocalCategory(id)
              onCategoryChange?.(id)
            }}
          >
            {label}
          </Button>
        ))}
      </div>
      <div className={cn('min-w-0 flex-1 space-y-5', sidebar && 'min-h-0 overflow-y-auto')}>
        <FormError>{error}</FormError>
        {error && (
          <Button variant="ghost" onClick={onReload}>
            重新读取
          </Button>
        )}
        {loading && (
          <div className="grid min-h-40 place-items-center">
            <Spinner aria-label="读取模板中" />
          </div>
        )}
        <div className="grid grid-cols-1 gap-x-4 gap-y-6 sm:grid-cols-2 xl:grid-cols-4">
          {items.map((item) => (
            <article key={item.id} className="group/card min-w-0">
              <Button
                variant="media"
                pressScale={1}
                disabled={disabled}
                aria-pressed={selected === item.id}
                aria-label={`${replicaActions && item.productTool ? '复刻模板' : '使用模板'}：${item.name}`}
                className={cn(
                  'relative block h-auto w-full overflow-hidden rounded-xl p-0',
                  selected === item.id && 'border-selection hover:border-selection',
                )}
                onClick={() => onSelect(item)}
              >
                <img
                  src={item.previewUrl}
                  alt={item.name}
                  loading="lazy"
                  className="aspect-square w-full object-cover object-top"
                />
                {selected === item.id && (
                  <span className="absolute top-3 right-3 rounded-full bg-foreground p-1.5 text-background">
                    <Check className="size-3.5" />
                  </span>
                )}
                <span className="absolute right-3 bottom-3 inline-flex min-h-8 items-center rounded-full bg-foreground px-4 text-background opacity-0 transition-opacity group-focus-within/card:opacity-100 group-hover/card:opacity-100 motion-reduce:transition-none [@media(hover:none)]:opacity-100">
                  {replicaActions && item.productTool ? '复刻' : '使用'}
                </span>
              </Button>
              <div className="mt-2 flex items-center justify-between">
                <span className="min-w-0 truncate">{item.name}</span>
                {item.productTool && (
                  <Tooltip content={'原创模板封面；示例不代表本站生成效果'}>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`查看示例：${item.name}`}
                      className="size-8 shrink-0 p-0 text-soft opacity-0 group-focus-within/card:opacity-100 group-hover/card:opacity-100 [@media(hover:none)]:opacity-100"
                      onClick={() => onExamples(item)}
                    >
                      <Expand className="size-3.5" />
                    </Button>
                  </Tooltip>
                )}
              </div>
            </article>
          ))}
        </div>
        {!loading && !error && !items.length && (
          <div className="grid min-h-40 place-items-center">
            <Image aria-label="没有匹配模板" className="size-12 text-muted-foreground" />
          </div>
        )}
      </div>
    </section>
  )
}
