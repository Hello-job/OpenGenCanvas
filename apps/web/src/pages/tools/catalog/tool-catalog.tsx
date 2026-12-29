import { useId } from 'react'
import { catalogGroups, type CatalogGroup } from '@opengencanvas/client/lib/tool-catalog'
import { Link } from '@tanstack/react-router'
import { catalogMessages as copy, catalogDescriptions } from '@/i18n/messages/tool-catalog'
import { catalogEntries } from './catalog-entries'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { cn } from '@opengencanvas/ui/lib/utils'
import { coverSlot } from '@opengencanvas/client/lib/tool-media'
import { useToolMedia } from '@/lib/media/hooks/use-tool-media'

export function ToolCatalog({
  scopeId,
  featured = false,
  category = '全部',
  onCategory,
}: {
  scopeId?: string
  featured?: boolean
  category?: CatalogGroup
  onCategory?: (c: CatalogGroup) => void
}) {
  const id = useId()
  const source = useToolMedia()
  const sections = featured
    ? (['精选'] as const)
    : category === '全部'
      ? catalogGroups.filter((g) => g !== '全部')
      : [category]
  return (
    <section className="space-y-6" aria-label={copy.catalog}>
      {!featured && (
        <div
          role="tablist"
          tabIndex={-1}
          aria-label={copy.groups}
          onKeyDown={(e) => {
            const index = catalogGroups.indexOf(category)
            const next =
              e.key === 'ArrowRight'
                ? index + 1
                : e.key === 'ArrowLeft'
                  ? index - 1
                  : e.key === 'Home'
                    ? 0
                    : e.key === 'End'
                      ? catalogGroups.length - 1
                      : undefined
            if (next === undefined) return
            e.preventDefault()
            const target = (next + catalogGroups.length) % catalogGroups.length
            e.currentTarget.querySelectorAll<HTMLButtonElement>('[role=tab]')[target]?.focus()
            onCategory?.(catalogGroups[target])
          }}
          className="sticky top-0 z-10 -mx-1 flex gap-1 overflow-x-auto bg-workspace/95 px-1 py-2 backdrop-blur"
        >
          {catalogGroups.map((g) => (
            <Button
              key={g}
              variant="ghost"
              size="sm"
              role="tab"
              id={id + g}
              aria-selected={category === g}
              tabIndex={category === g ? 0 : -1}
              aria-controls={id}
              onClick={() => onCategory?.(g)}
              className={cn(
                'h-9 min-w-16 shrink-0 rounded-full px-4 text-soft',
                g === category && 'bg-nav-active text-foreground',
              )}
            >
              {g}
            </Button>
          ))}
        </div>
      )}
      <div
        className="space-y-8"
        id={id}
        role={featured ? undefined : 'tabpanel'}
        aria-labelledby={featured ? undefined : id + category}
      >
        {sections.map((g) => (
          <section key={g} aria-label={g} className="space-y-3">
            {!featured && category === '全部' && <h2 className="px-2 font-semibold">{g}</h2>}
            <div
              className={cn(
                featured
                  ? 'flex gap-3 overflow-x-auto pb-1'
                  : 'grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4 xl:gap-4',
              )}
            >
              {catalogEntries(g, featured, category === '全部').map((t) => {
                const mixed = t.id === 'smart-edit'
                const { name, cover } = t
                return (
                  <Link
                    key={t.id}
                    aria-label={name}
                    data-catalog-id={t.id}
                    data-image-shortcut={'shortcut' in t ? t.shortcut : undefined}
                    to={t.path}
                    resetScroll={'utility' in t && !featured ? false : undefined}
                    search={{
                      scopeId,
                      category: featured ? undefined : category,
                      ...('utility' in t ? { utility: t.utility } : {}),
                      ...('preset' in t ? { preset: t.preset } : {}),
                      ...('entry' in t ? { entry: t.entry } : {}),
                      ...('shortcut' in t ? { tool: t.shortcut, mixed: mixed || undefined } : {}),
                      ...('workflow' in t ? { workflow: t.workflow } : {}),
                      ...('mode' in t ? { mode: t.mode } : {}),
                    }}
                    className={cn(
                      'group min-w-0 overflow-hidden rounded-2xl bg-card transition-colors hover:bg-field focus-visible:outline-offset-2',
                      featured ? 'flex min-h-16 shrink-0 items-center rounded-xl pr-3' : 'block',
                    )}
                  >
                    <div
                      className={cn(
                        'overflow-hidden',
                        featured ? 'size-16 shrink-0' : 'aspect-video',
                      )}
                    >
                      <img
                        src={source(
                          cover.startsWith('/tool-covers/') ? coverSlot(cover) : 'cover.' + t.id,
                          cover,
                        )}
                        alt=""
                        width={640}
                        height={360}
                        loading="lazy"
                        className="size-full object-cover transition-transform duration-200 group-hover:scale-[1.025] motion-reduce:transform-none"
                      />
                    </div>

                    <div className="min-w-0 px-3 py-3">
                      <span className="block font-medium">{name}</span>
                      {!featured && (
                        <p className="mt-1 text-xs leading-5 text-soft">
                          {catalogDescriptions[t.id]}
                        </p>
                      )}
                    </div>
                  </Link>
                )
              })}
            </div>
          </section>
        ))}
      </div>
    </section>
  )
}
