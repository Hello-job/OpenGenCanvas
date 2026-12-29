import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
// Layout and gestures adapted from tamen-web crop-panel.tsx; provenance in docs/ui-components.md.
import { InlineImageTool } from '@/pages/canvas/components/tools/inline-image-tool'
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
} from '@opengencanvas/ui/components/ui/beui/select'
import { useState } from 'react'
import { Check, X } from 'lucide-react'
import { IconButton, PrimaryButton } from '@opengencanvas/ui/components/ui/button'
import type {
  CropController,
  CropResizeHandle,
} from '@/pages/canvas/hooks/use-image-crop-controller'
import { cn } from '@opengencanvas/ui/lib/utils'

const handles: {
  id: CropResizeHandle
  label: string
  x: string
  y: string
  style: string
  mark: string
}[] = [
  {
    id: 'tl',
    label: '左上角',
    x: '0%',
    y: '0%',
    style: 'cursor-nwse-resize',
    mark: 'top-0 left-0 size-5 border-t-[3px] border-l-[3px]',
  },
  {
    id: 'tm',
    label: '上边',
    x: '50%',
    y: '0%',
    style: '-translate-x-1/2 cursor-ns-resize',
    mark: 'top-0 left-1/2 h-[3px] w-7 -translate-x-1/2 bg-contrast/90',
  },
  {
    id: 'tr',
    label: '右上角',
    x: '100%',
    y: '0%',
    style: '-translate-x-full cursor-nesw-resize',
    mark: 'top-0 right-0 size-5 border-t-[3px] border-r-[3px]',
  },
  {
    id: 'ml',
    label: '左边',
    x: '0%',
    y: '50%',
    style: '-translate-y-1/2 cursor-ew-resize',
    mark: 'top-1/2 left-0 h-7 w-[3px] -translate-y-1/2 bg-contrast/90',
  },
  {
    id: 'mr',
    label: '右边',
    x: '100%',
    y: '50%',
    style: '-translate-x-full -translate-y-1/2 cursor-ew-resize',
    mark: 'top-1/2 right-0 h-7 w-[3px] -translate-y-1/2 bg-contrast/90',
  },
  {
    id: 'bl',
    label: '左下角',
    x: '0%',
    y: '100%',
    style: '-translate-y-full cursor-nesw-resize',
    mark: 'bottom-0 left-0 size-5 border-b-[3px] border-l-[3px]',
  },
  {
    id: 'bm',
    label: '下边',
    x: '50%',
    y: '100%',
    style: '-translate-x-1/2 -translate-y-full cursor-ns-resize',
    mark: 'bottom-0 left-1/2 h-[3px] w-7 -translate-x-1/2 bg-contrast/90',
  },
  {
    id: 'br',
    label: '右下角',
    x: '100%',
    y: '100%',
    style: '-translate-x-full -translate-y-full cursor-nwse-resize',
    mark: 'right-0 bottom-0 size-5 border-r-[3px] border-b-[3px]',
  },
]

export function CropPanel({
  sourceImageUrl,
  controller,
  submitting,
  frozen,
  unavailable,
  inserted,
  error,
  onClose,
  onConfirm,
  restoreFocus,
}: {
  sourceImageUrl: string
  controller: CropController
  submitting: boolean
  frozen: boolean
  unavailable: boolean
  inserted: boolean
  error: string
  onClose: () => void
  restoreFocus: () => void
  onConfirm: () => void
}) {
  const [aspectOpen, setAspectOpen] = useState(false)
  const {
    aspect,
    setAspect,
    aspectOptions,
    imageRect,
    frameSize,
    offset,
    handleDragStart,
    handleResizeStart,
    handleKeyboard,
  } = controller
  const locked = submitting || frozen || unavailable
  return (
    <InlineImageTool
      label="裁剪图片"
      busy={submitting}
      onClose={onClose}
      restoreFocus={restoreFocus}
    >
      {imageRect && (
        <>
          <div className="pointer-events-auto absolute overflow-hidden" style={imageRect}>
            <img
              src={sourceImageUrl}
              alt=""
              draggable={false}
              className="pointer-events-none size-full object-contain"
            />
            <div
              className="absolute border border-contrast/80"
              style={{
                left: (imageRect.width - frameSize.width) / 2 + offset.x,
                top: (imageRect.height - frameSize.height) / 2 + offset.y,
                ...frameSize,
              }}
            >
              <div className="pointer-events-none absolute inset-0 shadow-[0_0_0_9999px_rgba(0,0,0,0.55)]" />
              <button
                type="button"
                aria-label="移动裁剪区域（方向键移动）"
                disabled={locked}
                onPointerDown={handleDragStart}
                onKeyDown={(event) => handleKeyboard(event)}
                className="absolute inset-0 size-full cursor-move touch-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-contrast/60"
              />
              {handles.map((handle) => (
                <button
                  key={handle.id}
                  type="button"
                  aria-label={`调整裁剪${handle.label}（方向键调整）`}
                  disabled={locked}
                  onPointerDown={handleResizeStart(handle.id)}
                  onKeyDown={(event) => handleKeyboard(event, handle.id)}
                  className={cn(
                    'absolute size-8 touch-none focus-visible:rounded focus-visible:outline focus-visible:outline-1 focus-visible:outline-contrast/60',
                    handle.style,
                  )}
                  style={{ left: handle.x, top: handle.y }}
                >
                  <span
                    className={cn('pointer-events-none absolute border-contrast/90', handle.mark)}
                  />
                </button>
              ))}
            </div>
          </div>
          <div
            className="pointer-events-auto absolute z-10 -translate-x-1/2"
            style={{
              left: Math.max(
                152,
                Math.min(window.innerWidth - 152, imageRect.left + imageRect.width / 2),
              ),
              top: Math.max(
                12,
                Math.min(
                  window.innerHeight - (error ? 120 : 64),
                  imageRect.top + imageRect.height + 12,
                ),
              ),
            }}
          >
            <div className="flex items-center gap-2 rounded-xl border border-line bg-surface px-2 py-1.5 shadow-panel">
              <IconButton
                aria-label={inserted ? '返回画布' : '取消裁剪'}
                disabled={submitting}
                onClick={onClose}
              >
                <X />
              </IconButton>
              <Select
                value={aspect}
                open={aspectOpen}
                onOpenChange={setAspectOpen}
                disabled={locked}
                onValueChange={(value) => {
                  const option = aspectOptions.find((item) => item.value === value)
                  if (option) setAspect(option.value)
                }}
              >
                <SelectTrigger
                  aria-label="裁剪比例"
                  className="h-8 min-w-28 border-0 bg-accent px-3"
                >
                  {aspectOptions.find((option) => option.value === aspect)?.label}
                </SelectTrigger>
                <SelectContent className="w-32">
                  {aspectOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value} label={option.label}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <PrimaryButton
                type="button"
                disabled={submitting || unavailable}
                onClick={onConfirm}
                className="h-8 shrink-0 px-3 py-1.5"
              >
                {submitting ? <Spinner aria-hidden /> : <Check className="size-3.5" />}
                {inserted ? '重试保存' : frozen ? '重试上传' : '确认'}
              </PrimaryButton>
            </div>
            {error && <FormError>{error}</FormError>}
          </div>
        </>
      )}
      {!imageRect && (
        <div className="pointer-events-auto absolute top-6 left-1/2 flex -translate-x-1/2 items-center gap-3 rounded-xl bg-surface p-3">
          <span>原图不可用</span>
          <IconButton aria-label="取消裁剪" onClick={onClose}>
            <X />
          </IconButton>
        </div>
      )}
    </InlineImageTool>
  )
}
