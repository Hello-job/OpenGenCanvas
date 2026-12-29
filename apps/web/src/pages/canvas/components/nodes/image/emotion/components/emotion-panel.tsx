import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { ArrowUp, ScanFace, X } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { imageToolLabel as t } from '@/pages/canvas/components/nodes/image/tool-labels'
import { EmotionControls } from './emotion-controls'
import { EmotionCharacterChip } from './emotion-character-chip'
import { ImageGenerationOptions } from '../../generation-options'
import type { CanvasFaceAdjustments, CanvasFaceBox } from '../types'

export function EmotionPanel({
  sourceUrl,
  faces,
  selectedIds,
  activeId,
  width,
  height,
  adjustments,
  resolution,
  resolutions,
  count,
  counts,
  disabled,
  generationDisabled,
  error,
  onSelect,
  onRemove,
  onResolutionChange,
  onCountChange,
  onManual,
  onChange,
  onClose,
  onGenerate,
}: {
  sourceUrl: string
  faces: CanvasFaceBox[]
  selectedIds: string[]
  activeId: string
  width: number
  height: number
  adjustments: CanvasFaceAdjustments
  resolution: string
  resolutions: string[]
  count: number
  counts: number[]
  disabled: boolean
  generationDisabled: boolean
  error: string | null
  onSelect: (id: string) => void
  onRemove: (id: string) => void
  onResolutionChange: (value: string) => void
  onCountChange: (value: number) => void
  onManual: () => void
  onChange: (value: CanvasFaceAdjustments) => void
  onClose: () => void
  onGenerate: () => void
}) {
  return (
    <section
      aria-label={t('canvas.mediaToolEmotion')}
      data-emotion-panel
      className="w-[580px] max-w-[calc(100vw-32px)] overflow-hidden rounded-composer border border-line bg-panel text-sm text-foreground shadow-panel"
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('canvas.emotion.closeTool')}
            onClick={onClose}
            disabled={disabled}
          >
            <X aria-hidden="true" className="size-3.5" />
          </Button>
          <span aria-hidden="true" className="h-5 border-r border-line" />
          <h2 className="font-medium whitespace-nowrap">{t('canvas.mediaToolEmotion')}</h2>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <ImageGenerationOptions
            resolution={resolution}
            resolutions={resolutions}
            count={count}
            counts={counts}
            disabled={disabled}
            onResolutionChange={onResolutionChange}
            onCountChange={onCountChange}
          />
          <Button
            variant="brand"
            size="icon"
            disabled={disabled || generationDisabled}
            aria-label={t('canvas.emotion.generate')}
            onClick={onGenerate}
          >
            <ArrowUp aria-hidden="true" className="size-3.5" />
          </Button>
        </div>
      </div>
      <div data-emotion-characters className="flex flex-wrap items-center gap-2 px-3 pt-3">
        {selectedIds.map((id) => {
          const face = faces.find((item) => item.id === id)
          if (!face) return null
          const number = faces.indexOf(face) + 1
          return (
            <EmotionCharacterChip
              key={id}
              face={face}
              sourceUrl={sourceUrl}
              width={width}
              height={height}
              number={number}
              active={id === activeId}
              disabled={disabled}
              onSelect={() => onSelect(id)}
              onRemove={() => onRemove(id)}
            />
          )
        })}
        <Button
          variant="ghost"
          disabled={disabled}
          title={t('canvas.emotion.manual')}
          aria-label={t('canvas.emotion.manual')}
          onClick={onManual}
          className="h-8 gap-1.5 px-2 py-0 text-foreground hover:bg-surface-hover disabled:text-muted-foreground"
        >
          <ScanFace className="size-3.5" />
          {t('canvas.emotion.manual')}
        </Button>
      </div>
      <div className="p-3">
        <EmotionControls
          key={activeId}
          adjustments={adjustments}
          disabled={disabled}
          onChange={onChange}
        />
      </div>
      {error ? <FormError>{error}</FormError> : null}
    </section>
  )
}
