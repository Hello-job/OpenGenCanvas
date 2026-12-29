import { X } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { imageToolLabel as t } from '@/pages/canvas/components/nodes/image/tool-labels'
import { cn } from '@opengencanvas/ui/lib/utils'
import type { CanvasFaceBox } from '../types'

export function EmotionCharacterChip({
  face,
  sourceUrl,
  width,
  height,
  number,
  active,
  disabled,
  onSelect,
  onRemove,
}: {
  face: CanvasFaceBox
  sourceUrl: string
  width: number
  height: number
  number: number
  active: boolean
  disabled: boolean
  onSelect: () => void
  onRemove: () => void
}) {
  return (
    <div
      data-emotion-character-chip
      className={cn(
        'group/character inline-flex h-8 shrink-0 items-center rounded-control border border-line pr-0.5',
        active ? 'bg-surface-hover' : 'bg-field',
      )}
    >
      <Button
        variant="ghost"
        disabled={disabled}
        aria-pressed={active}
        onClick={onSelect}
        className="h-full gap-1.5 rounded-control py-0 pr-1 pl-1 text-foreground"
      >
        <span
          aria-hidden="true"
          className="size-5 rounded-control bg-cover"
          style={{
            backgroundImage: `url(${JSON.stringify(sourceUrl)})`,
            backgroundSize: `${(width / Math.max(1, face.width)) * 100}% ${(height / Math.max(1, face.height)) * 100}%`,
            backgroundPosition: `${(face.x / Math.max(1, width - face.width)) * 100}% ${(face.y / Math.max(1, height - face.height)) * 100}%`,
          }}
        />
        {t('canvas.emotion.character', { number })}
      </Button>
      <Button
        variant="ghost"
        disabled={disabled}
        aria-label={t('canvas.emotion.removeCharacter', { number })}
        onClick={onRemove}
        className="pointer-events-none size-8 rounded-control p-0 text-soft opacity-0 transition-opacity group-hover/character:pointer-events-auto group-hover/character:opacity-100 group-has-[:focus-visible]/character:pointer-events-auto group-has-[:focus-visible]/character:opacity-100 hover:text-foreground motion-reduce:transition-none [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100"
      >
        <X aria-hidden="true" className="size-3.5" />
      </Button>
    </div>
  )
}
