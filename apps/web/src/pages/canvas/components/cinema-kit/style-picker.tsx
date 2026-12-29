import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { cinemaStyles } from '@/constants/cinema-kit'
import { cn } from '@opengencanvas/ui/lib/utils'

export function StylePicker({ value, save }: { value?: string; save: (next?: string) => void }) {
  const [index, setIndex] = useState(
    Math.max(
      0,
      cinemaStyles.findIndex(([name]) => name === value),
    ),
  )
  const offset = (n: number) => (index + n + cinemaStyles.length) % cinemaStyles.length
  return (
    <>
      <div className="min-h-0 overflow-y-auto">
        <div className="relative mx-auto flex max-w-full items-center justify-center overflow-hidden py-4">
          {[-2, -1, 0, 1, 2].map((delta) => {
            const i = offset(delta)
            const [name, cover] = cinemaStyles[i]
            return (
              <button
                key={name}
                type="button"
                tabIndex={delta === 0 ? 0 : -1}
                aria-label={name}
                aria-pressed={delta === 0}
                className={cn(
                  'aspect-video w-[76%] cursor-pointer overflow-hidden rounded-content bg-secondary focus-visible:ring-1 focus-visible:ring-selection motion-safe:transition-[transform,filter] motion-safe:duration-300 motion-safe:ease-out',
                  delta !== 0 && 'absolute',
                )}
                style={{
                  zIndex: 3 - Math.abs(delta),
                  transform: `perspective(700px) translateX(${delta * 11}%) rotateY(${-delta * 6}deg) scale(${1 - Math.abs(delta) * 0.055})`,
                  filter: `brightness(${1 - Math.abs(delta) * 0.32})`,
                }}
                onClick={() => setIndex(i)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                    e.preventDefault()
                    setIndex(offset(e.key === 'ArrowRight' ? 1 : -1))
                  }
                }}
              >
                <img
                  src={'/skill-covers/' + cover + '.webp'}
                  alt=""
                  className="size-full object-cover"
                />
              </button>
            )
          })}
        </div>
        <p aria-live="polite" className="text-center">
          {cinemaStyles[index][0]}
        </p>
        <div className="my-3 flex flex-wrap items-center justify-center">
          <Button
            variant="ghost"
            size="icon"
            aria-label="上一种风格"
            onClick={() => setIndex(offset(-1))}
          >
            <ChevronLeft className="size-3.5" />
          </Button>
          {cinemaStyles.map(([name], i) => (
            <Button
              key={name}
              variant="ghost"
              size="icon"
              aria-label={name}
              aria-pressed={i === index}
              className="size-8"
              onClick={() => setIndex(i)}
            >
              <span
                className={cn(
                  'size-1.5 rounded-full bg-muted-foreground',
                  i === index && 'w-4 bg-foreground',
                )}
              />
            </Button>
          ))}
          <Button
            variant="ghost"
            size="icon"
            aria-label="下一种风格"
            onClick={() => setIndex(offset(1))}
          >
            <ChevronRight className="size-3.5" />
          </Button>
        </div>
      </div>
      <footer className="flex justify-end gap-2">
        {value && (
          <Button variant="ghost" onClick={() => save(undefined)}>
            清除
          </Button>
        )}
        <Button onClick={() => save(cinemaStyles[index][0])}>确认</Button>
      </footer>
    </>
  )
}
