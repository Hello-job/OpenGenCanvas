import { skillSeries } from '@opengencanvas/client/i18n/messages/creative-skills'
import { useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ChevronLeft, ChevronRight, Search } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { SkillCover } from '@opengencanvas/ui/components/skills/skill-cover'
import type { CreativeSkill } from '@opengencanvas/client/types/agent'
import { cn } from '@opengencanvas/ui/lib/utils'

const features = [
  ['短剧工作室', '/drama-studio', 'mm-short-drama-production'],
  ['画布', '/canvas', 'mm-storyboard-keyframes'],
  ['营销工作室', '/marketing-studio', 'mm-brand-ad'],
  ['视频复刻', '/tools/video-generator', 'mm-fashion-scene-video-planner'],
  ['妆造焕新', '/tools/image-makeover', 'mm-lip-product-ad-generator'],
  ['图片复刻', '/tools/image-remake', 'mm-product-dynamic-poster-video'],
] as const
const sections = [
  ['drama', '短剧漫剧'],
  ['film', '影视作品'],
  ['animation', '动画动漫'],
  ...skillSeries,
  ['ecommerce', '电商'],
  ['general', '通用创作'],
] as const
export function CreationDiscovery({
  scopeId,
  skills,
  onSkill,
  personal,
  busy,
}: {
  scopeId: string
  skills: CreativeSkill[]
  onSkill: (s: CreativeSkill) => void
  personal: boolean
  busy: boolean
}) {
  const track = useRef<HTMLDivElement>(null)
  const [category, setCategory] = useState('featured'),
    [search, setSearch] = useState('')
  const available = sections.filter(([id]) => skills.some((s) => (s.category ?? 'general') === id))
  const groups = available
    .filter(([id]) => category === 'featured' || category === id)
    .map(([id, title]) => ({
      id,
      title,
      items: skills.filter(
        (s) =>
          (s.category ?? 'general') === id &&
          (s.name + ' ' + s.description).toLowerCase().includes(search.trim().toLowerCase()),
      ),
    }))
    .filter((g) => g.items.length)
  return (
    <div className="mx-auto mt-8 grid w-full max-w-[1536px] min-w-0 grid-cols-1 gap-8 pb-10 md:mt-10 md:gap-10">
      <section aria-label="最近上新" className="group @container relative">
        <div
          ref={track}
          className="flex h-[154px] snap-x [scrollbar-width:none] gap-3 overflow-x-auto md:h-[180px] md:gap-4 @min-[880px]:grid @min-[880px]:h-auto @min-[880px]:grid-cols-[1.15fr_3fr] @min-[880px]:overflow-visible"
        >
          <Link
            to="/marketing-studio"
            search={{ scopeId }}
            className="relative flex aspect-video shrink-0 snap-start items-end overflow-hidden rounded-2xl bg-card p-4 @min-[880px]:w-full"
          >
            <img
              src="/skill-covers/mm-3d-product-commercial.webp"
              alt=""
              className="absolute inset-0 size-full object-cover"
            />
            <span className="absolute inset-0 bg-linear-to-t from-black/75 via-transparent to-transparent" />
            <span className="relative font-medium text-white">商品广告创作</span>
          </Link>
          <div className="grid shrink-0 grid-flow-col grid-rows-2 gap-2 md:gap-3 @min-[880px]:grid-cols-3">
            {features.map(([label, path, cover]) => (
              <Link
                key={path}
                to={path}
                search={
                  path === '/tools/video-generator' ? { scopeId, workflow: 'remake' } : { scopeId }
                }
                className="flex w-56 snap-start items-center gap-3 overflow-hidden rounded-2xl bg-card text-sm hover:bg-field md:w-72 @min-[880px]:w-auto"
              >
                <img
                  src={'/skill-covers/' + cover + '.webp'}
                  alt=""
                  className="h-full w-[46%] object-cover @min-[880px]:min-h-0"
                />
                {label}
              </Link>
            ))}
          </div>
        </div>
        {[-1, 1].map((d) => (
          <IconButton
            key={d}
            aria-label={d < 0 ? '向前浏览上新' : '向后浏览上新'}
            onClick={() => track.current?.scrollBy({ left: d * (track.current.clientWidth - 80) })}
            className={cn(
              'absolute top-1/2 -translate-y-1/2 rounded-full bg-black/70 text-white opacity-0 group-hover:opacity-100 focus:opacity-100 @min-[880px]:hidden [@media(hover:none)]:opacity-100',
              d < 0 ? 'left-1' : 'right-1',
            )}
          >
            {d < 0 ? <ChevronLeft /> : <ChevronRight />}
          </IconButton>
        ))}
      </section>
      {personal && (
        <section aria-label="创作模板" className="grid min-w-0 gap-5">
          <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
            <div
              role="group"
              aria-label="模板分类"
              className="flex min-w-0 flex-1 [scrollbar-width:none] items-center gap-1 overflow-x-auto"
            >
              {[['featured', '精选'], ...available].map(([id, label]) => (
                <Button
                  key={id}
                  variant="ghost"
                  size="sm"
                  className={cn(
                    'shrink-0 rounded-full px-4',
                    category === id && 'bg-field text-foreground',
                  )}
                  aria-pressed={category === id}
                  onClick={() => setCategory(id)}
                >
                  {label}
                </Button>
              ))}
            </div>
            <label className="flex w-full items-center gap-2 rounded-xl border border-line px-3 sm:w-52">
              <Search className="size-3.5 shrink-0 text-soft" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="搜索创作模板"
                placeholder="搜索模板"
                className="h-8 w-full border-0 bg-transparent px-0"
              />
            </label>
          </div>
          {groups.map((g) => (
            <section key={g.id} className="grid gap-3">
              <div className="flex items-center justify-between">
                <h2 className="font-medium">{g.title}</h2>
                {category === 'featured' && g.items.length > 3 && (
                  <Button variant="ghost" size="sm" onClick={() => setCategory(g.id)}>
                    更多
                    <ChevronRight className="size-3.5" />
                  </Button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4">
                {(category === 'featured' ? g.items.slice(0, 3) : g.items).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    disabled={busy}
                    onClick={() => onSkill(s)}
                    aria-label={'使用模板：' + s.name}
                    className="relative overflow-hidden rounded-2xl bg-card text-left hover:brightness-110"
                  >
                    <SkillCover url={s.coverUrl} name={s.name} />
                    <span className="absolute inset-x-0 bottom-0 truncate bg-linear-to-t from-black/90 to-transparent p-3 pt-7 text-white">
                      {s.name}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          ))}
          {!groups.length && search && (
            <div role="status" className="text-soft">
              没有匹配的模板
            </div>
          )}
        </section>
      )}
    </div>
  )
}
