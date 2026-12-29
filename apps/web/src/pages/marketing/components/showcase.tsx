import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Box,
  Image,
  Video,
  Maximize,
  Pencil,
  Headphones,
  Workflow,
} from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { ModelIcon } from '@opengencanvas/ui/components/icons/model-icon'
import { Cta, PreviewVideo, SectionHeading } from '@/pages/marketing/components/primitives'
import { containerClass, displayClass, media, models } from '@/pages/marketing/content'
import { categories, tools, marketingMessages as messages } from '@/i18n/messages/marketing'
import { cn } from '@opengencanvas/ui/lib/utils'

function ModelCard({ model, duplicate }: { model: (typeof models)[number]; duplicate: boolean }) {
  const [hovered, setHovered] = useState(false)
  return (
    <a
      href={model.href}
      aria-label={model.name}
      tabIndex={duplicate ? -1 : 0}
      aria-hidden={duplicate}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setHovered(true)}
      onBlur={() => setHovered(false)}
      className="group relative flex h-[280px] w-[220px] shrink-0 items-center justify-center gap-2.5 overflow-hidden bg-white text-[#171717] outline-offset-4 focus-visible:outline-2 focus-visible:outline-[#adadad]"
    >
      <div
        className={cn(
          'absolute inset-0 transition-opacity duration-500 motion-reduce:transition-none',
          hovered ? 'opacity-100' : 'opacity-0',
        )}
      >
        {'src' in model.preview ? (
          <PreviewVideo
            src={model.preview.src}
            poster={model.preview.poster}
            active={hovered}
            className="size-full object-cover"
          />
        ) : (
          <img
            src={model.preview.poster}
            alt=""
            loading="lazy"
            className="size-full object-cover"
          />
        )}
        <div className="absolute inset-0 bg-black/25" />
      </div>
      <span
        className={cn(
          'relative z-10 flex items-center gap-2.5 text-sm font-medium',
          hovered && 'text-white',
        )}
      >
        <ModelIcon
          model={model}
          className={cn('size-[18px]', hovered ? '[color-scheme:dark]' : '[color-scheme:light]')}
        />
        {model.name}
      </span>
    </a>
  )
}
export function Models() {
  return (
    <section id="models" className="overflow-hidden py-16 lg:py-24">
      <SectionHeading
        center
        title={messages.modelsTitle}
        description={messages.modelsDescription}
        className="mb-12 lg:mb-12"
      />
      <div className="group [scrollbar-width:none] overflow-x-auto motion-reduce:overflow-x-auto">
        <div className="flex w-max animate-[opengencanvas-marquee_85s_linear_infinite] gap-2 group-focus-within:[animation-play-state:paused] group-hover:[animation-play-state:paused] motion-reduce:animate-none">
          {[0, 1].map((copy) =>
            models.map((model) => (
              <ModelCard key={`${model.name}-${copy}`} model={model} duplicate={copy === 1} />
            )),
          )}
        </div>
      </div>
    </section>
  )
}
export function Workflows() {
  return (
    <section className="w-full py-16 sm:py-20 lg:py-[12vh]">
      <SectionHeading
        title={messages.workflowTitle}
        description={messages.workflowDescription}
        cta={<Cta />}
      />
      <div className={containerClass}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-[403px_391px_391px] xl:grid-rows-[318px_512px] xl:justify-center">
          <article className="relative flex flex-col gap-6 overflow-hidden rounded-xl bg-[#dededc] text-[#292928] xl:row-span-2">
            <div className="flex flex-col gap-4 p-8 md:p-10">
              <h3 className={cn(displayClass, 'text-xl leading-tight lg:text-2xl')}>
                {messages.toolboxTitle}
              </h3>
              <p className="text-base leading-normal">{messages.startWorkflow}</p>
            </div>
            <img
              src="/tool-covers/image-makeover.webp"
              alt=""
              loading="lazy"
              className="mt-auto aspect-[4/5] w-full object-cover xl:h-[551px]"
            />
          </article>
          <article className="relative flex flex-col overflow-hidden rounded-xl bg-[#111] text-[#e3e3e1] xl:col-span-2 xl:flex-row xl:items-stretch">
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 bg-[radial-gradient(#ffffff1a_1px,transparent_1px)] [background-size:18px_18px]"
            />
            <div className="relative flex flex-col gap-4 p-8 md:p-10 xl:max-w-[400px] xl:shrink-0">
              <h3 className={cn(displayClass, 'text-xl leading-tight lg:text-2xl')}>
                {messages.canvasTitle}
              </h3>
              <p className="text-base leading-normal text-[#b0b0ad]">
                {messages.canvasDescription}
              </p>
            </div>
            <img
              src={media('storyboard.jpg')}
              alt=""
              loading="lazy"
              className="relative aspect-video w-full object-cover object-left xl:aspect-auto xl:h-[293px] xl:w-auto xl:max-w-none xl:flex-none xl:self-center"
            />
          </article>
          <article className="relative flex flex-col gap-6 overflow-hidden rounded-xl bg-[#171717] text-white">
            <div className="flex flex-col gap-4 p-8 md:p-10">
              <h3 className={cn(displayClass, 'text-xl leading-tight lg:text-2xl')}>
                {messages.sharedTitle}
              </h3>
              <p className="text-base leading-normal text-[#e3c2c2]">
                {messages.sharedDescription}
              </p>
            </div>
            <img
              src={media('team-canvas.jpg')}
              alt=""
              loading="lazy"
              className="mt-auto h-auto w-full object-cover"
            />
          </article>
          <article className="relative min-h-[450px] overflow-hidden rounded-xl text-white">
            <img
              src={media('scene-v1.webp')}
              alt=""
              loading="lazy"
              className="absolute inset-0 size-full object-cover"
            />
            <div className="relative z-10 flex flex-col gap-4 bg-linear-to-b from-black/65 to-transparent p-8 pb-24 md:p-10 md:pb-28">
              <h3 className={cn(displayClass, 'text-xl leading-tight lg:text-2xl')}>
                {messages.shotTitle}
              </h3>
              <p className="text-base leading-normal text-white/90">{messages.shotDescription}</p>
            </div>
          </article>
        </div>
      </div>
    </section>
  )
}
const toolIcons: Record<string, typeof Image> = {
  images: Image,
  video: Video,
  expand: Maximize,
  edit: Pencil,
  headphones: Headphones,
  '3d': Box,
}
export function ToolCatalog() {
  const [category, setCategory] = useState('Featured')
  const [edges, setEdges] = useState({ start: true, end: false })
  const rail = useRef<HTMLDivElement>(null)
  const filtered = tools.filter((tool) =>
    category === 'Featured' ? tool.featured : tool.category === category,
  )

  useEffect(() => {
    const node = rail.current
    if (!node) return
    node.scrollTo({ left: 0 })
    const measure = () =>
      setEdges({
        start: node.scrollLeft <= 1,
        end: node.scrollLeft + node.clientWidth >= node.scrollWidth - 1,
      })
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    measure()
    node.addEventListener('scroll', measure, { passive: true })
    return () => {
      observer.disconnect()
      node.removeEventListener('scroll', measure)
    }
  }, [category])
  const scroll = (direction: number) =>
    rail.current?.scrollBy({
      left: direction * 440,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'instant'
        : 'smooth',
    })
  return (
    <section id="tools" className="py-16 lg:py-24">
      <SectionHeading
        title="Pick a tool, start creating"
        description="Generate, upscale, edit—your creative workflow starts here."
        className="mb-2 lg:mb-2"
      />
      <div className={cn(containerClass, 'mb-8 flex items-center justify-between gap-4')}>
        <div
          role="group"
          aria-label="Tool category"
          className="flex max-w-full [scrollbar-width:none] overflow-x-auto rounded-full bg-white p-1"
        >
          {categories.map((value) => (
            <Button
              key={value}
              variant="ghost"
              aria-pressed={category === value}
              onClick={() => setCategory(value)}
              className={cn(
                'h-10 shrink-0 rounded-full px-4 text-sm text-[#111] hover:bg-black/5',
                category === value && 'bg-[#191919] text-white hover:bg-[#191919]',
              )}
            >
              {value}
            </Button>
          ))}
        </div>
        <div className="hidden gap-2 md:flex">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Previous tools"
            disabled={edges.start}
            onClick={() => scroll(-1)}
            className="size-10 rounded-full bg-black/10 text-[#111]"
          >
            <ArrowLeft className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Next tools"
            disabled={edges.end}
            onClick={() => scroll(1)}
            className="size-10 rounded-full bg-black/10 text-[#111]"
          >
            <ArrowRight className="size-4" />
          </Button>
        </div>
      </div>
      <div
        ref={rail}
        className="flex [scrollbar-width:none] gap-4 overflow-x-auto pr-8 pl-8 lg:pl-[max(32px,calc((100vw-1216px)/2))]"
      >
        {filtered.map((tool) => {
          const Icon = toolIcons[tool.icon] ?? Workflow
          return (
            <a
              key={tool.name}
              href={tool.href}
              className="flex min-h-[192px] w-[200px] shrink-0 flex-col gap-3 rounded-3xl bg-white p-[18px] text-[#171717] transition-transform hover:-translate-y-1 focus-visible:outline-2 focus-visible:outline-[#adadad] motion-reduce:transition-none"
            >
              <span
                className={cn(
                  'flex size-12 items-center justify-center rounded-2xl',
                  tool.category === 'Image'
                    ? 'bg-[#f0efff] text-[#655ee8]'
                    : 'bg-[#edfaf5] text-[#75bba8]',
                )}
              >
                <Icon aria-hidden className="size-5" />
              </span>
              <div>
                <h3 className="text-sm font-medium">{tool.name}</h3>
                <p className="mt-1 text-xs leading-relaxed text-[#494949]">{tool.description}</p>
              </div>
            </a>
          )
        })}
        {category === 'Featured' && (
          <a
            href="/ai-tools"
            className="flex min-h-[192px] w-[200px] shrink-0 flex-col justify-between rounded-3xl bg-white p-[18px] text-sm text-[#171717]"
          >
            All tools
            <ArrowUpRightIcon />
          </a>
        )}
      </div>
    </section>
  )
}
function ArrowUpRightIcon() {
  return <ArrowRight aria-hidden className="size-5 -rotate-45" />
}
