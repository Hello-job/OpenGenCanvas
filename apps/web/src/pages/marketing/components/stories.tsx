import { useRef, useState } from 'react'
import { useReducedMotion } from 'motion/react'
import { ShieldCheck, Settings, Images, Workflow, History, ListChecks } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import {
  Cta,
  PlayLabel,
  PreviewVideo,
  SectionHeading,
  type Film,
} from '@/pages/marketing/components/primitives'
import { containerClass, displayClass, media, exampleMedia } from '@/pages/marketing/content'
import {
  originals,
  useCases,
  teamWorkspaces,
  teamFeatures,
  marketingMessages as messages,
} from '@/i18n/messages/marketing'
import { cn } from '@opengencanvas/ui/lib/utils'

export function UseCases() {
  return (
    <section className="py-16 sm:py-20 lg:py-[12vh]">
      <SectionHeading
        title={messages.useCasesTitle}
        description={messages.useCasesDescription}
        cta={<Cta />}
      />
      <div className={cn(containerClass, 'grid gap-4 md:grid-cols-3')}>
        {useCases.map((item) => (
          <article
            key={item.title}
            className="relative flex min-h-[500px] items-end overflow-hidden rounded-xl p-6 text-white"
          >
            <img
              src={media(item.image)}
              alt={item.title}
              loading="lazy"
              className="absolute inset-0 size-full object-cover"
            />
            <div className="absolute inset-0 bg-linear-to-t from-black/70 via-transparent to-transparent" />
            <div className="relative">
              <h3 className={cn(displayClass, 'text-2xl leading-tight')}>{item.title}</h3>
              <p className="mt-3 text-base leading-relaxed text-white/75">{item.description}</p>
            </div>
          </article>
        ))}
        <article className="relative flex min-h-[405px] items-end overflow-hidden rounded-xl p-6 text-white md:col-span-3">
          <PreviewVideo
            {...exampleMedia('scene')}
            className="absolute inset-0 size-full object-cover"
          />
          <div className="absolute inset-0 bg-linear-to-t from-black/45 to-transparent" />
          <div className="relative max-w-lg">
            <h3 className={cn(displayClass, 'text-2xl leading-tight')}>Filmmaking</h3>
            <p className="mt-3 text-base leading-relaxed text-white/75">
              Characters, storyboards, and concepts to explore. Cinematic tools made for the final
              frame.
            </p>
          </div>
        </article>
      </div>
    </section>
  )
}
export function Originals({ onFilm }: { onFilm: (film: Film) => void }) {
  const [slide, setSlide] = useState(0)
  const reduced = useReducedMotion()
  const rail = useRef<HTMLDivElement>(null)
  const touch = useRef<number | null>(null)
  function select(value: number) {
    setSlide((value + originals.length) % originals.length)
  }
  return (
    <section id="originals" className="overflow-hidden py-16 lg:py-24">
      <SectionHeading
        title={messages.examplesTitle}
        description={messages.examplesDescription}
        cta={<Cta href="/tools/video-generator">{messages.createVideo}</Cta>}
      />
      <div
        role="region"
        aria-roledescription="carousel"
        aria-label={messages.examplesTitle}
        onTouchStart={(event) => {
          touch.current = event.touches[0].clientX
        }}
        onTouchEnd={(event) => {
          if (touch.current !== null) {
            const delta = event.changedTouches[0].clientX - touch.current
            if (Math.abs(delta) > 50) select(slide + (delta < 0 ? 1 : -1))
            touch.current = null
          }
        }}
      >
        <div
          ref={rail}
          className="mx-auto w-[85vw] max-w-[1092px] [--slide-gap:32px] lg:[--slide-gap:96px]"
        >
          <div
            className="flex gap-8 transition-transform duration-500 motion-reduce:transition-none lg:gap-24"
            style={{ transform: `translateX(calc(${slide} * (-100% - var(--slide-gap))))` }}
          >
            {originals.map((item, index) => (
              <article
                key={item.id}
                aria-label={`${index + 1} of ${originals.length}: ${item.title}`}
                aria-hidden={index !== slide}
                inert={index !== slide}
                className={cn(
                  'relative aspect-video w-full shrink-0 overflow-hidden rounded-3xl bg-black text-white',
                  index !== slide && 'scale-85',
                )}
              >
                <PreviewVideo
                  {...exampleMedia(item.id)}
                  active={index === slide && !reduced}
                  className="absolute inset-0 size-full object-cover"
                />
                <div className="absolute inset-0 bg-linear-to-t from-black/65 via-black/5 to-black/10" />
                <div className="absolute inset-x-0 bottom-0 flex flex-col gap-4 p-6 lg:p-12">
                  <p className="text-xs">{messages.exampleLabel}</p>
                  <div className="max-w-sm">
                    <h3 className="text-sm font-semibold">{item.title}</h3>
                    <p className="mt-2 hidden text-sm leading-relaxed md:block">
                      {item.description}
                    </p>
                  </div>
                  <Button
                    onClick={() => onFilm({ title: item.title, ...exampleMedia(item.id) })}
                    className="h-12 w-fit gap-2 rounded-lg bg-white/20 px-6 text-base text-white hover:bg-white/30"
                  >
                    <PlayLabel />
                  </Button>
                </div>
              </article>
            ))}
          </div>
        </div>
        <div className="mt-4 flex items-center justify-center gap-1" aria-label="Choose a slide">
          {originals.map((item, index) => (
            <Button
              key={item.id}
              variant="ghost"
              size="icon"
              aria-label={`Go to slide ${index + 1}`}
              aria-pressed={index === slide}
              onClick={() => select(index)}
              onKeyDown={(event) => {
                if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
                  event.preventDefault()
                  const next =
                    (slide + (event.key === 'ArrowRight' ? 1 : -1) + originals.length) %
                    originals.length
                  select(next)
                  event.currentTarget.parentElement
                    ?.querySelector<HTMLButtonElement>(`[aria-label="Go to slide ${next + 1}"]`)
                    ?.focus()
                }
              }}
              className="size-8 rounded-full hover:bg-black/5"
            >
              <span
                className={cn(
                  'h-2.5 rounded-full bg-black/40',
                  index === slide ? 'w-8 bg-black/60' : 'w-2.5',
                )}
              />
            </Button>
          ))}
        </div>
      </div>
    </section>
  )
}
const featureIcons = {
  settings: Settings,
  shield: ShieldCheck,
  images: Images,
  canvas: Workflow,
  history: History,
  list: ListChecks,
}
export function Teams() {
  return (
    <section id="teams" className="bg-[#1a1a1a] text-[#f5f5f5]">
      <div className={cn(containerClass, 'py-20 lg:py-[20vh]')}>
        <h2 className={cn(displayClass, 'max-w-2xl text-[40px] leading-[1.15] lg:text-[55px]')}>
          {messages.teamTitle}
        </h2>
        <div className="mt-16 grid gap-10 lg:grid-cols-2 lg:gap-12">
          {teamWorkspaces.map((plan, index) => (
            <div key={plan.title}>
              <h3 className={cn(displayClass, 'text-[28px]')}>{plan.title}</h3>
              <p className="mt-1 text-lg leading-[1.5] text-white/40">{plan.description}</p>
              <Cta
                href={plan.href}
                light={index === 0}
                arrow={false}
                className={cn('mt-8', index === 1 && 'border border-white/20 bg-transparent')}
              >
                {plan.cta}
              </Cta>
            </div>
          ))}
        </div>
        <article className="mt-16 rounded-xl bg-[#1f1f1f] p-8 lg:p-12">
          <h3 className={cn(displayClass, 'text-[28px] leading-tight')}>{messages.teamHeading}</h3>
          <div className="mt-12 grid gap-8 md:grid-cols-2 lg:grid-cols-3">
            {teamFeatures.map(({ title, description, icon }) => {
              const Icon = featureIcons[icon]
              return (
                <div key={title} className="flex gap-4">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-white/20">
                    <Icon className="size-4" aria-hidden />
                  </span>
                  <div>
                    <h4 className="text-lg">{title}</h4>
                    <p className="mt-1 text-lg leading-relaxed text-white/40">{description}</p>
                  </div>
                </div>
              )
            })}
          </div>
        </article>
      </div>
    </section>
  )
}
