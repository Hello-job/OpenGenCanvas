import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useReducedMotion } from 'motion/react'
import { ArrowRight, Play, X } from 'lucide-react'
import { Button, ButtonLink } from '@opengencanvas/ui/components/ui/beui/button/base'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { cn } from '@opengencanvas/ui/lib/utils'
import { containerClass, headingClass } from '@/pages/marketing/content'

export function Cta({
  children = 'Start creating',
  href = '/workbench',
  light = false,
  arrow = true,
  className,
}: {
  children?: ReactNode
  href?: string
  light?: boolean
  arrow?: boolean
  className?: string
}) {
  return (
    <ButtonLink
      href={href}
      className={cn(
        'h-12 w-fit gap-2 rounded-lg px-6 text-base font-medium',
        light ? 'bg-white text-black hover:bg-white/90' : 'bg-[#111] text-white hover:bg-[#292929]',
        className,
      )}
    >
      {children}
      {arrow && <ArrowRight aria-hidden className="size-4" />}
    </ButtonLink>
  )
}
export function SectionHeading({
  title,
  description,
  cta,
  center = false,
  className,
}: {
  title: ReactNode
  description: string
  cta?: ReactNode
  center?: boolean
  className?: string
}) {
  return (
    <div
      className={cn(
        containerClass,
        'mb-10 flex flex-col gap-6 lg:mb-14 lg:flex-row lg:items-end lg:justify-between',
        center && 'text-center lg:justify-center',
        className,
      )}
    >
      <div className={cn('min-w-0', center && 'mx-auto max-w-2xl')}>
        <h2 className={headingClass}>{title}</h2>
        <p className={cn('mt-4 max-w-2xl text-lg leading-[1.5]', center && 'mx-auto')}>
          {description}
        </p>
      </div>
      {cta}
    </div>
  )
}
export function PreviewVideo({
  src,
  poster,
  className,
  active = true,
}: {
  src: string
  poster?: string
  className?: string
  active?: boolean
}) {
  const ref = useRef<HTMLVideoElement>(null)
  const reduce = useReducedMotion()
  useEffect(() => {
    const video = ref.current
    if (!video) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && active && !reduce) {
          void video.play().catch(() => {})
        } else video.pause()
      },
      { rootMargin: '100px' },
    )
    observer.observe(video)
    return () => {
      observer.disconnect()
      video.pause()
    }
  }, [active, reduce, src])
  return (
    <video
      ref={ref}
      src={src}
      poster={poster}
      muted
      loop
      playsInline
      preload="none"
      aria-hidden
      tabIndex={-1}
      className={className}
    />
  )
}
export type Film = { src: string; poster?: string; title: string }
export function FilmDialog({ film, onClose }: { film: Film | null; onClose: () => void }) {
  const [failed, setFailed] = useState(false)
  return (
    <Dialog.Root
      open={!!film}
      onOpenChange={(open) => {
        if (!open) {
          onClose()
          setFailed(false)
        }
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[100] bg-black/75" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed top-1/2 left-1/2 z-[101] w-full max-w-[1200px] -translate-x-1/2 -translate-y-1/2 px-4 [font-family:system-ui,sans-serif] md:w-[calc(100%-6rem)] md:px-0"
        >
          <Dialog.Title className="sr-only">{film?.title}</Dialog.Title>
          <Dialog.Close asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Close video"
              className="absolute -top-10 right-3 text-white hover:bg-white/10 md:top-0 md:-right-10"
            >
              <X className="size-5" />
            </Button>
          </Dialog.Close>
          {film && (
            <video
              key={film.src}
              src={film.src}
              poster={film.poster}
              controls
              autoPlay
              playsInline
              onError={() => setFailed(true)}
              className="aspect-video w-full rounded-xl bg-black"
            >
              <track
                kind="captions"
                src="/marketing/opengencanvas/captions.vtt"
                srcLang="en"
                label="No spoken dialogue"
              />
            </video>
          )}
          {failed && <Alert className="mt-3 text-white">Video could not be loaded.</Alert>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
export function PlayLabel() {
  return (
    <>
      <Play aria-hidden className="size-3.5 fill-current" />
      Watch the video
    </>
  )
}
