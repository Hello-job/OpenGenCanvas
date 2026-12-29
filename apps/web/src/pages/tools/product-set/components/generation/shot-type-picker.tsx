import { Check } from 'lucide-react'
import { selectableShots } from '@opengencanvas/client/lib/product-set/options'
import type { ProductSetSelection } from '@opengencanvas/client/types/image-tool'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { cn } from '@opengencanvas/ui/lib/utils'
import { shotExampleCovers } from '@opengencanvas/client/lib/product-set/examples'
import { useToolMedia } from '@/lib/media/hooks/use-tool-media'

export function ShotTypePicker({
  selection,
  onChange,
  disabled,
}: {
  selection: ProductSetSelection
  onChange: (next: ProductSetSelection) => void
  disabled: boolean
}) {
  const selected = selection.shotTypes ?? []
  const media = useToolMedia()
  return (
    <div role="group" aria-label="图片类型" className="grid grid-cols-3 gap-x-2 gap-y-3">
      {selectableShots.map(([kind, label]) => {
        const active = selected.includes(kind)
        return (
          <Button
            key={kind}
            type="button"
            variant="ghost"
            pressScale={1}
            disabled={disabled}
            aria-pressed={active}
            className="group h-auto min-w-0 flex-col gap-1 rounded-lg p-0 hover:bg-transparent"
            onClick={() =>
              onChange({
                ...selection,
                shotTypes: active ? selected.filter((id) => id !== kind) : [...selected, kind],
              })
            }
          >
            <span
              className={cn(
                'relative aspect-[4/3] w-full overflow-hidden rounded-lg border-2 border-transparent bg-field group-hover:border-border-strong',
                active && 'border-foreground group-hover:border-foreground',
              )}
            >
              <img
                src={media(`example.product-set.shot.${kind}`, shotExampleCovers[kind])}
                alt=""
                className="size-full object-cover"
              />
              {active && (
                <span className="absolute top-1 right-1 grid size-5 place-items-center rounded-full bg-foreground text-background">
                  <Check aria-hidden className="size-3.5" />
                </span>
              )}
            </span>
            <span className={cn('text-sm text-soft', active && 'font-medium text-foreground')}>
              {label}
            </span>
          </Button>
        )
      })}
    </div>
  )
}
