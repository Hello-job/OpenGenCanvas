import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { canvasMessages } from '@/i18n/messages/canvas'
import { cn } from '@opengencanvas/ui/lib/utils'
import type { MediaAsset } from '@/types/media'
import { useCoverFlowDrag } from './hooks/use-cover-flow-drag'
import { CoverFlowCard } from './cover-flow-card'

const t = canvasMessages.nodeHistory

interface CardCoverFlowProps {
  className?: string
  compact?: boolean
  items: { asset: MediaAsset; title: string }[]
  activeIndex: number
  onSelect: (index: number) => void
}

export function CardCoverFlow({
  className = '',
  compact = false,
  items,
  activeIndex,
  onSelect,
}: CardCoverFlowProps) {
  const { position, ...dragHandlers } = useCoverFlowDrag(activeIndex, items.length, onSelect)
  const toPrev = () => onSelect(Math.max(0, activeIndex - 1))
  const toNext = () => onSelect(Math.min(items.length - 1, activeIndex + 1))

  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Arrow navigation is delegated from the carousel controls.
    <section
      className={cn(
        'relative flex h-full w-full min-w-0 flex-col items-center justify-center overflow-hidden py-4 select-none',
        className,
      )}
      aria-label={t.carousel}
      role="group"
      aria-roledescription={t.carouselRole}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.target instanceof Element && event.target.closest('video, audio')) return
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault()
          if (event.key === 'ArrowLeft') toPrev()
          else toNext()
        }
      }}
    >
      <div
        className={cn(
          'relative isolate flex w-full touch-pan-y items-center justify-center [&_button]:cursor-grab [&_button]:active:cursor-grabbing',
          compact ? 'h-[min(40dvh,26rem)]' : 'h-[min(58dvh,36rem)]',
        )}
        {...dragHandlers}
      >
        {items.map((item, index) => (
          <CoverFlowCard
            key={`${item.asset.id}:${item.asset.url}`}
            asset={item.asset}
            title={item.title}
            index={index}
            activeIndex={activeIndex}
            position={position}
            onSelect={() => onSelect(index)}
          />
        ))}
        <Button
          variant="ghost"
          size="icon"
          className="absolute top-1/2 left-2 z-[101] h-10 w-10 -translate-y-1/2 rounded-full border border-border-strong bg-secondary/40 hover:bg-surface-hover sm:left-6 sm:h-12 sm:w-12"
          disabled={activeIndex <= 0}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={toPrev}
          aria-label={t.previous}
        >
          <ChevronLeft className="h-5 w-5" aria-hidden />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="absolute top-1/2 right-2 z-[101] h-10 w-10 -translate-y-1/2 rounded-full border border-border-strong bg-secondary/40 hover:bg-surface-hover sm:right-6 sm:h-12 sm:w-12"
          disabled={activeIndex >= items.length - 1}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={toNext}
          aria-label={t.next}
        >
          <ChevronRight className="h-5 w-5" aria-hidden />
        </Button>
      </div>
      <div className="relative mt-3 flex max-w-full flex-col items-center gap-2">
        <div className="flex max-w-full items-center gap-1 overflow-x-auto">
          {items.map((item, i) => (
            <Button
              key={`${item.asset.id}-${i}`}
              variant="ghost"
              className="h-6 w-6 shrink-0 rounded-full p-0 hover:bg-secondary/50"
              aria-label={t.position({
                current: i + 1,
                total: items.length,
              })}
              aria-pressed={activeIndex === i}
              onClick={() => onSelect(i)}
            >
              <span
                className={cn(
                  'h-2 w-2 rounded-full transition-[transform,background-color] duration-300 motion-reduce:transition-none',
                  activeIndex === i ? 'scale-110 bg-foreground' : 'scale-75 bg-muted-foreground',
                )}
                aria-hidden
              />
            </Button>
          ))}
        </div>
        <span className="text-sm text-soft tabular-nums">
          {activeIndex + 1} / {items.length}
        </span>
      </div>
    </section>
  )
}
