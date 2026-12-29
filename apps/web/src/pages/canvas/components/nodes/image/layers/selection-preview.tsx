import { X } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
export function SelectionPreview({
  box,
  url,
  ratio,
  label,
  onRemove,
}: {
  box: number[]
  url: string
  ratio: number
  label: string
  onRemove: () => void
}) {
  const width = (box[2] - box[0]) / 1000,
    height = (box[3] - box[1]) / 1000
  const imageWidth = 24 * Math.max(1 / Math.max(width, 0.001), ratio / Math.max(height, 0.001)),
    imageHeight = imageWidth / ratio
  return (
    <div className="inline-flex shrink-0 items-center gap-1 rounded-control border border-line px-1.5 text-sm text-soft">
      <span className="relative size-6 overflow-hidden rounded-full bg-field">
        <img
          src={url}
          alt=""
          draggable={false}
          className="pointer-events-none absolute max-w-none"
          style={{
            width: imageWidth,
            height: imageHeight,
            left: 12 - (box[0] / 1000 + width / 2) * imageWidth,
            top: 12 - (box[1] / 1000 + height / 2) * imageHeight,
          }}
        />
      </span>
      {label}
      <Button
        size="icon"
        variant="ghost"
        aria-label={'移除' + label}
        onClick={onRemove}
        className="size-8"
      >
        <X className="size-3.5" />
      </Button>
    </div>
  )
}
