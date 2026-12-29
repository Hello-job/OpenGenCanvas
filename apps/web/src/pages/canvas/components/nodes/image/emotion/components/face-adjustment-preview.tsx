import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { useRef } from 'react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { imageToolLabel as t } from '@/pages/canvas/components/nodes/image/tool-labels'
import type { CanvasFaceAdjustments, EmotionPadPosition, FaceAdjustmentTab } from '../types'
import { usePortraitSpritePreview } from '../hooks/use-portrait-sprite-preview'
import { emotionPresetPosition } from '../utils/emotion-pad'
import { canvasEmotionPresets, neutralEmotionPreset } from '../utils/presets'

export function FaceAdjustmentPreview({
  adjustments,
  tab,
  position,
}: {
  adjustments: CanvasFaceAdjustments
  tab: FaceAdjustmentTab
  position?: EmotionPadPosition | null
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const preset =
    canvasEmotionPresets.find((item) => item.id === adjustments.presetId) ?? neutralEmotionPreset
  const { status, hasPreview, retry } = usePortraitSpritePreview(
    canvas,
    tab,
    position ?? emotionPresetPosition(preset),
    adjustments,
  )
  return (
    <div
      className="relative h-full min-h-48 overflow-hidden rounded-content bg-field"
      data-face-preview-ready={status === 'ready'}
      data-face-preview-kind="sprite"
      aria-busy={status === 'loading'}
    >
      <canvas
        ref={canvas}
        width={512}
        height={512}
        role="img"
        aria-label={t('canvas.emotion.preview')}
        className="size-full object-contain"
      />
      {status === 'loading' && !hasPreview ? (
        <div
          role="status"
          className="absolute inset-0 grid place-content-center bg-field text-muted-foreground"
        >
          {t('canvas.emotion.loadingPreview')}
        </div>
      ) : null}
      {status === 'error' ? (
        <div className="absolute inset-0 grid place-content-center gap-2 bg-field p-3 text-center text-soft">
          <Alert>{t('canvas.emotion.previewUnavailable')}</Alert>
          <Button variant="ghost" onClick={retry}>
            {t('canvas.emotion.retry')}
          </Button>
        </div>
      ) : null}
    </div>
  )
}
