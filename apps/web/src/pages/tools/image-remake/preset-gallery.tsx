import { Check } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { cn } from '@opengencanvas/ui/lib/utils'
import type { RemakePreset } from '@opengencanvas/client/lib/image-presets'

export function PresetGallery({
  title,
  presets,
  uniform,
  selected,
  disabled,
  choose,
  source,
}: {
  title: string
  uniform: boolean
  presets: readonly RemakePreset[]
  selected?: string
  disabled: boolean
  choose: (preset: RemakePreset) => void
  source: (preset: RemakePreset) => string
}) {
  const preview = presets.find((preset) => preset.id === selected) ?? presets[0]
  return (
    <section
      aria-label="效果预设"
      className="min-h-0 min-w-0 flex-1 overflow-y-auto rounded-[20px] border border-line bg-background p-3"
    >
      <header className="flex flex-col items-center justify-center gap-4 py-8 lg:h-[381px] lg:justify-start lg:pt-7">
        <img
          alt=""
          className="aspect-video h-36 max-w-[80%] rounded-2xl object-cover sm:h-auto sm:w-[360px]"
          src={source(preview)}
        />
        <h2 className="font-semibold">{title}</h2>
      </header>
      <div
        className={
          uniform
            ? 'grid grid-cols-2 gap-2 xl:grid-cols-3 2xl:grid-cols-4'
            : 'columns-2 gap-2 xl:columns-3 2xl:columns-4'
        }
      >
        {presets.map((preset, index) => (
          <Button
            key={preset.id}
            type="button"
            variant="ghost"
            pressScale={1}
            aria-label={`使用预设：${preset.name}`}
            aria-pressed={selected === preset.id}
            disabled={disabled}
            onClick={() => choose(preset)}
            className={cn(
              'group relative block h-auto w-full break-inside-avoid overflow-hidden rounded-2xl p-0',
              !uniform && 'mb-2',
              selected === preset.id && 'ring-2 ring-foreground ring-inset',
            )}
          >
            <img
              alt=""
              src={source(preset)}
              className={cn(
                'w-full object-cover',
                uniform
                  ? 'aspect-[3/4]'
                  : index % 3 === 0
                    ? 'aspect-[4/5]'
                    : index % 3 === 1
                      ? 'aspect-square'
                      : 'aspect-[4/3]',
              )}
            />
            <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 px-3 pt-6 pb-2 text-left text-white">
              {preset.name}
            </span>
            {selected === preset.id && (
              <span className="absolute top-2 right-2 grid size-6 place-items-center rounded-full bg-foreground text-background">
                <Check className="size-3.5" />
              </span>
            )}
          </Button>
        ))}
      </div>
    </section>
  )
}
