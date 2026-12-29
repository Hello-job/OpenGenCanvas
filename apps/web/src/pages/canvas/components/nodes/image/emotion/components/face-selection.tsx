import { useId } from 'react'
import { useStore } from '@xyflow/react'
import { ManualFaceSelection } from './manual-face-selection'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { imageToolLabel as t } from '@/pages/canvas/components/nodes/image/tool-labels'
import type { CanvasFaceBox } from '../types'

export function FaceSelection({
  faces,
  width,
  height,
  activeId,
  manual,
  disabled,
  onSelect,
  onAdd,
  onCancel,
}: {
  faces: CanvasFaceBox[]
  width: number
  height: number
  activeId: string | null
  manual: boolean
  disabled: boolean
  onSelect: (id: string) => void
  onAdd: (face: CanvasFaceBox) => void
  onCancel?: () => void
}) {
  const maskId = useId()
  const zoom = useStore((state) => state.transform[2])
  if (!width || !height) return null
  if (manual)
    return (
      <ManualFaceSelection
        width={width}
        height={height}
        disabled={disabled}
        onConfirm={onAdd}
        onCancel={onCancel}
      />
    )
  return (
    <div
      data-emotion-face-selection
      role="group"
      aria-label={t('canvas.emotion.selectFaces')}
      className="pointer-events-none absolute inset-0"
    >
      {faces.length > 0 && (
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 size-full"
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="none"
        >
          <defs>
            <mask id={maskId}>
              <rect width={width} height={height} fill="white" />
              {faces.map((face) => (
                <rect
                  key={face.id}
                  x={face.x}
                  y={face.y}
                  width={face.width}
                  height={face.height}
                  rx={Math.min(face.width, face.height) * 0.12}
                  fill="black"
                />
              ))}
            </mask>
          </defs>
          <rect width={width} height={height} fill="rgb(0 0 0 / 70%)" mask={`url(#${maskId})`} />
        </svg>
      )}
      {faces.map((face, index) => (
        <Button
          key={face.id}
          variant="ghost"
          disabled={disabled}
          aria-pressed={face.id === activeId}
          aria-label={t('canvas.emotion.selectFace', { number: index + 1 })}
          className={`absolute min-h-0 min-w-0 rounded-control border-2 bg-transparent p-0 hover:bg-contrast/10 active:bg-contrast/20 ${face.id === activeId ? 'border-contrast' : 'border-foreground'} pointer-events-auto`}
          style={{
            left: `${(face.x / width) * 100}%`,
            top: `${(face.y / height) * 100}%`,
            width: `${(face.width / width) * 100}%`,
            height: `${(face.height / height) * 100}%`,
          }}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => onSelect(face.id)}
        >
          <span
            className="pointer-events-none absolute bottom-full left-0 mb-1 w-max origin-bottom-left rounded-control bg-popover px-2 py-1 text-sm whitespace-nowrap text-foreground"
            style={{ scale: zoom }}
          >
            {t('canvas.emotion.character', { number: index + 1 })}
          </span>
        </Button>
      ))}
    </div>
  )
}
