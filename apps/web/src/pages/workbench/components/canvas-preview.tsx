import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { useRef, useState } from 'react'
import { useInView } from 'motion/react'
import { ImageOff } from 'lucide-react'
import { CanvasIcon } from '@opengencanvas/ui/components/icons/product-icons'
import { useCanvasPreview } from '@/pages/workbench/hooks/use-canvas-preview'
import { cn } from '@opengencanvas/ui/lib/utils'
import type { CanvasSummary } from '@/types/canvas'
import type { ImageAsset } from '@opengencanvas/client/types/image-generation'

export function CanvasPreview({ userId, canvas }: { userId: string; canvas: CanvasSummary }) {
  const ref = useRef<HTMLDivElement>(null)
  const visible = useInView(ref, { once: true, margin: '160px' })
  const preview = useCanvasPreview(userId, canvas, visible)
  const data = preview.data
  return (
    <div
      ref={ref}
      className="relative aspect-video overflow-hidden rounded-[var(--radius-content)] border border-border bg-card transition-colors duration-150 group-hover:border-border-strong group-focus-visible:border-selection motion-reduce:transition-none"
    >
      {preview.isError ? (
        <div className="flex h-full items-center justify-center gap-2 text-muted-foreground">
          <ImageOff className="size-3.5" aria-hidden="true" />
          <span>预览不可用</span>
        </div>
      ) : !data ? (
        <div
          className="grid h-full place-items-center text-muted-foreground"
          role="status"
          aria-label="读取预览中"
        >
          <Spinner aria-hidden />
        </div>
      ) : data.images.length ? (
        <div
          className={cn(
            'grid h-full',
            data.images.length > 1 && 'absolute inset-1 h-auto gap-1 overflow-hidden rounded-lg',
            data.images.length === 2 && 'grid-cols-2',
            data.images.length === 3 && 'grid-cols-[1.6fr_1fr] grid-rows-2',
          )}
        >
          {data.images.map((asset, index) => (
            <PreviewImage
              key={asset.id}
              asset={asset}
              className={data.images.length === 3 && index === 0 ? 'row-span-2' : undefined}
            />
          ))}
        </div>
      ) : data.text ? (
        <div className="flex h-full flex-col justify-center p-4">
          <p className="line-clamp-4 whitespace-pre-wrap text-soft">{data.text}</p>
        </div>
      ) : (
        <div className="grid h-full place-items-center text-placeholder">
          <CanvasIcon className="size-12" aria-hidden />
        </div>
      )}
    </div>
  )
}

function PreviewImage({ asset, className }: { asset: ImageAsset; className?: string }) {
  const [failed, setFailed] = useState(false)
  return (
    <div
      className={cn('grid min-h-0 min-w-0 place-items-center overflow-hidden bg-field', className)}
    >
      {failed ? (
        <span className="flex items-center gap-2 text-muted-foreground">
          <ImageOff className="size-3.5" aria-hidden="true" />
          图片不可用
        </span>
      ) : (
        <img
          src={asset.url}
          width={asset.width}
          height={asset.height}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      )}
    </div>
  )
}
