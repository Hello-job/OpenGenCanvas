import { ScanFace, X } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { imageToolLabel as t } from '@/pages/canvas/components/nodes/image/tool-labels'

import { CropSelectionFrame } from '../../crop/selection-frame'
import { CropAspectRatioSelect } from '../../crop/aspect-select'
import { useCropFrame } from '@/pages/canvas/hooks/use-canvas-crop-frame'
import type { CanvasFaceBox } from '../types'

export function ManualFaceSelection({
  width,
  height,
  disabled,
  onConfirm,
  onCancel,
}: {
  width: number
  height: number
  disabled: boolean
  onConfirm: (face: CanvasFaceBox) => void
  onCancel?: () => void
}) {
  const bounds = { width, height }
  const controller = useCropFrame({
    bounds,
    initialScale: 0.3,
    defaultAspect: 'free',
    allowDraw: true,
    disabled,
    minSize: Math.max(18, Math.min(width, height) * 0.025),
    onConfirm: (frame) =>
      onConfirm({
        id: `manual-${crypto.randomUUID()}`,
        source: 'manual',
        x: frame.left,
        y: frame.top,
        width: frame.width,
        height: frame.height,
      }),
    onCancel,
  })
  return (
    <CropSelectionFrame
      controller={controller}
      bounds={bounds}
      disabled={disabled}
      focusOnMount
      data-emotion-face-selection
      data-manual-face-selection
    >
      <div
        data-crop-toolbar
        data-canvas-controls
        className="pointer-events-auto absolute bottom-full left-1/2 mb-3 flex h-10 w-max max-w-[calc(100vw-24px)] -translate-x-1/2 items-center gap-2 rounded-dialog border border-line bg-surface px-2 text-sm shadow-panel"
      >
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('canvas.emotion.cancelManual')}
          onClick={onCancel}
        >
          <X aria-hidden="true" className="size-3.5" />
        </Button>
        <span aria-hidden="true" className="h-5 border-r border-line" />
        <ScanFace aria-hidden="true" className="shrink-0 text-foreground" />
        <CropAspectRatioSelect
          value={controller.aspect}
          onChange={controller.setAspect}
          disabled={disabled}
        />
        <Button
          variant="primary"
          disabled={disabled}
          aria-label={t('canvas.emotion.confirmManual')}
          className="px-3"
          onClick={controller.confirm}
        >
          {t('canvas.emotion.confirmManual')}
        </Button>
      </div>
    </CropSelectionFrame>
  )
}
