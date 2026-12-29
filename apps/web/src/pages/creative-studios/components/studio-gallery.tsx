import { useEffect, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowRight, ChevronLeft, ChevronRight, Film, Image as ImageIcon } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { cn } from '@opengencanvas/ui/lib/utils'
import { studioCover, marketingPresets, dramaPresets, type StudioPreset } from '../studio-presets'
import type { ProductTool } from '@opengencanvas/client/lib/product-set/tools'

export function MarketingHero({ onPreview }: { onPreview: (p: StudioPreset) => void }) {
  const [active, setActive] = useState(0),
    [hover, setHover] = useState(false),
    [focus, setFocus] = useState(false)
  const slides = marketingPresets.slice(0, 5)
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    if (hover || focus) return
    const timer = window.setInterval(() => {
      if (!media.matches && !document.hidden) setActive((n) => (n + 1) % 5)
    }, 5000)
    return () => clearInterval(timer)
  }, [hover, focus])
  return (
    <div
      aria-label="营销模板轮播"
      className="group relative mx-auto w-full max-w-[1000px] overflow-hidden"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setFocus(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocus(false)
      }}
    >
      <div className="relative mx-auto h-32 w-full md:h-[200px]">
        {slides.map((p, i) => {
          const offset = ((i - active + 7) % 5) - 2
          return (
            <button
              type="button"
              key={p.title}
              aria-label={'预览' + p.title}
              aria-current={offset === 0 ? 'true' : undefined}
              onClick={() => (offset === 0 ? onPreview(p) : setActive(i))}
              className="absolute top-1/2 left-1/2 h-full w-[39%] max-w-[300px] overflow-hidden rounded-2xl border border-line motion-safe:transition-[transform,filter] motion-safe:duration-500"
              style={{
                zIndex: 3 - Math.abs(offset),
                transform: `translate(-50%,-50%) translateX(${offset * 65}%) scale(${1 - Math.abs(offset) * 0.15})`,
                filter: `brightness(${1 - Math.abs(offset) * 0.16})`,
              }}
            >
              <img alt="" className="size-full object-cover" src={studioCover(p.cover)} />
            </button>
          )
        })}
      </div>
      {[-1, 1].map((d) => (
        <IconButton
          type="button"
          key={d}
          aria-label={d < 0 ? '上一个营销示例' : '下一个营销示例'}
          onClick={() => setActive((n) => (n + 5 + d) % 5)}
          className={cn(
            'absolute top-1/2 z-10 -translate-y-1/2 rounded-full bg-black/60 text-white opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100',
            d < 0 ? 'left-1' : 'right-1',
          )}
        >
          {d < 0 ? <ChevronLeft /> : <ChevronRight />}
        </IconButton>
      ))}
    </div>
  )
}

const quick = [
  ['商品套图', 'product-set', 'mm-ecommerce-visual-creator'],
  ['视频复刻', 'remake', 'mm-fashion-scene-video-planner'],
  ['商品精修', 'product-retouch', 'mm-lip-product-ad-generator'],
  ['商品换色', 'product-recolor', 'mm-handdrawn-product-poster-motion'],
  ['广告海报复刻', 'hot-seller-replicate', 'mm-brand-ad'],
  ['图片多尺寸', 'resize', 'mm-digital-product-promo-generator'],
  ['视频改画幅', 'reframe', 'mm-editable-product-motion-films'],
  ['商品详情页', 'detail-page', 'mm-3d-product-commercial'],
  ['图片翻译', 'translate', 'mm-minimalist-product-ad-generator'],
  ['妆造焕新', 'image-makeover', 'mm-fashion-scene-video-planner'],
  ['图片复刻', 'image-remake', 'mm-product-dynamic-poster-video'],
] as const
export function MarketingTools({
  scopeId,
  disabled,
  useProduct,
  onProduct,
}: {
  scopeId: string
  disabled: boolean
  useProduct: boolean
  onProduct: (t: ProductTool) => void
}) {
  const track = useRef<HTMLDivElement>(null)
  return (
    <section className="group relative min-w-0" aria-label="营销快捷工具">
      <div ref={track} className="flex snap-x [scrollbar-width:none] gap-2 overflow-x-auto py-1">
        {quick.map(([label, id, cover]) => {
          const cls =
            'relative flex h-[122px] w-[164px] shrink-0 snap-start flex-col justify-end overflow-hidden rounded-2xl p-3 text-left text-white hover:brightness-110'
          const content = (
            <>
              <img
                alt=""
                src={studioCover(cover)}
                className="absolute inset-0 size-full object-cover"
              />
              <span className="absolute inset-0 bg-linear-to-t from-black/85 via-black/20 to-transparent" />
              <span className="relative flex items-center gap-2">
                {id === 'remake' || id === 'reframe' ? (
                  <Film className="size-3.5" />
                ) : (
                  <ImageIcon className="size-3.5" />
                )}
                {label}
              </span>
            </>
          )
          if (id === 'remake' || id === 'reframe')
            return (
              <Link
                className={cls}
                key={id}
                to="/tools/video-generator"
                search={{ scopeId, workflow: id }}
              >
                {content}
              </Link>
            )
          if (id === 'image-makeover' || id === 'image-remake')
            return (
              <Link className={cls} key={id} to={`/tools/${id}`} search={{ scopeId }}>
                {content}
              </Link>
            )
          if (id === 'resize' || id === 'translate')
            return (
              <Link
                className={cls}
                key={id}
                to={id === 'resize' ? '/tools/image-resize' : '/tools/image-translate'}
                search={{ scopeId }}
              >
                {content}
              </Link>
            )
          return useProduct ? (
            <button
              type="button"
              disabled={disabled}
              key={id}
              className={cls}
              onClick={() => onProduct(id)}
            >
              {content}
            </button>
          ) : (
            <Link key={id} className={cls} to={`/tools/${id}`} search={{ scopeId }}>
              {content}
            </Link>
          )
        })}
      </div>
      {[-1, 1].map((d) => (
        <IconButton
          key={d}
          aria-label={d === 1 ? '向右浏览工具' : '向左浏览工具'}
          className={cn(
            'absolute top-1/2 -translate-y-1/2 rounded-full bg-black/70 text-white opacity-0 group-hover:opacity-100 focus:opacity-100 [@media(hover:none)]:opacity-100',
            d === 1 ? 'right-1' : 'left-1',
          )}
          onClick={() => track.current?.scrollBy({ left: d * (track.current.clientWidth - 80) })}
        >
          {d === 1 ? <ChevronRight /> : <ChevronLeft />}
        </IconButton>
      ))}
    </section>
  )
}
export function StudioGallery({
  studio,
  onPreview,
}: {
  studio: 'marketing' | 'drama'
  onPreview: (p: StudioPreset) => void
}) {
  const list = studio === 'drama' ? dramaPresets : marketingPresets
  const [filter, setFilter] = useState('全部')
  return (
    <section aria-label={studio === 'drama' ? '精选作品' : '营销模板'} className="grid gap-4">
      {studio === 'drama' && <h2 className="font-semibold">精选作品</h2>}
      <div className="flex gap-1 overflow-auto" role="group" aria-label="模板分类">
        {['全部', ...new Set(list.map((p) => p.category))].map((label) => (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            aria-pressed={label === filter}
            key={label}
            onClick={() => setFilter(label)}
            className={cn(
              'shrink-0 rounded-full px-4',
              label === filter && 'bg-field text-foreground',
            )}
          >
            {label}
          </Button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
        {list
          .filter((p) => filter === '全部' || p.category === filter)
          .map((p) => (
            <button
              type="button"
              key={p.title}
              onClick={() => onPreview(p)}
              aria-label={'预览模板：' + p.title}
              className="group relative overflow-hidden rounded-2xl bg-card text-left"
            >
              <img
                loading="lazy"
                alt=""
                src={studioCover(p.cover)}
                className="aspect-[4/3] w-full object-cover"
              />
              <span className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-linear-to-t from-black/80 to-transparent p-3 pt-7 text-white">
                {p.title}
                <ArrowRight className="size-3.5" />
              </span>
            </button>
          ))}
      </div>
    </section>
  )
}
