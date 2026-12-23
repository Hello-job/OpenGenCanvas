import {
  catalogGroups,
  videoWorkflows,
  imageShortcuts,
  type CatalogGroup,
} from '@openmera/client/lib/tool-catalog'
import { dedicatedImageTools } from '@/lib/image-tool/dedicated-tools'
import { Link } from '@tanstack/react-router'
import { productTools } from '@openmera/client/lib/product-set/tools'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import { cn } from '@openmera/ui/lib/utils'
import { coverSlot } from '@openmera/client/lib/tool-media'
import { useToolMedia } from '@/lib/media/hooks/use-tool-media'

const tools = [
  {
    name: '图片生成',
    path: '/tools/image-generator',
    entry: 'catalog',
    cover: '/tool-covers/image-generate.webp',
    category: '图片',
  },
  ...dedicatedImageTools.map((tool) => ({
    ...tool,
    cover: `/tool-covers/${tool.id}.webp`,
    category: '图片',
  })),
  {
    name: '视频生成',
    path: '/tools/video-generator',
    cover: '/tool-covers/video-generate.webp',
    category: '视频',
  },
  {
    name: '数字人',
    path: '/workbench',
    mode: 'digitalHuman',
    cover: '/tool-covers/digital-human.webp',
    category: '视频',
  },
  ...videoWorkflows.map((tool) => ({
    ...tool,
    workflow: tool.id,
    path: '/tools/video-generator' as const,
    category: '视频',
  })),
  ...imageShortcuts.map((shortcut) => ({
    ...shortcut,
    path: '/ai-tools' as const,
    shortcut: shortcut.id,
  })),
  ...productTools.map((tool) => ({
    ...tool,
    cover: `/tool-covers/${tool.id}.webp`,
    category: '营销与商品',
  })),
] as const

const picks = [
  'remake',
  'studio',
  'enhance',
  'retake',
  'reverse',
  '/tools/image-remake',
  '/tools/product-set',
  '/tools/image-makeover',
  '/tools/image-resize',
  'cutout',
  'crop',
  'lighting',
]
const featuredTools = picks.flatMap((key) =>
  tools.filter(
    (t) => ('shortcut' in t ? t.shortcut : 'workflow' in t ? t.workflow : t.path) === key,
  ),
)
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
  const source = useToolMedia()
  const sections = featured
    ? (['精选'] as const)
    : category === '全部'
      ? catalogGroups.filter((g) => g !== '全部')
      : [category]
  return (
    <section className="space-y-6" aria-label="AI 工具目录">
      {!featured && (
        <div
          role="group"
          aria-label="工具分类"
          className="sticky top-0 z-10 -mx-1 flex gap-1 overflow-x-auto bg-workspace/95 px-1 py-2 backdrop-blur"
        >
          {catalogGroups.map((g) => (
            <Button
              key={g}
              variant="ghost"
              size="sm"
              aria-pressed={category === g}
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
            {(g === '精选' ? featuredTools : tools.filter((t) => t.category === g)).map((t) => {
              const mixed = g === '精选' && 'shortcut' in t && t.shortcut === 'studio'
              const name = mixed ? '智能编辑' : t.name
              const cover = mixed ? '/tool-covers/smart-edit.webp' : t.cover
              return (
                <Link
                  key={'shortcut' in t ? t.shortcut : 'workflow' in t ? t.workflow : t.path}
                  aria-label={
                    !featured && category === '全部' && g === '精选' ? '精选：' + name : name
                  }
                  data-image-shortcut={'shortcut' in t ? t.shortcut : undefined}
                  to={t.path}
                  search={{
                    scopeId,
                    category: featured ? undefined : category,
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
                      src={source(coverSlot(cover), cover)}
                      alt=""
                      width={640}
                      height={360}
                      loading="lazy"
                      className="size-full object-cover transition-transform duration-200 group-hover:scale-[1.025] motion-reduce:transform-none"
                    />
                  </div>
                  <span
                    className={cn(
                      'block truncate px-3 py-3 font-medium',
                      !featured && 'min-h-[66px]',
                    )}
                  >
                    {name}
                  </span>
                </Link>
              )
            })}
          </div>
        </section>
      ))}
    </section>
  )
}
