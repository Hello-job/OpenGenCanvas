import { useRef, useState } from 'react'
import { ArrowRight, ChevronLeft, ChevronRight, Expand, Info, X } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import {
  productExamples,
  type ProductExampleImage,
} from '@opengencanvas/client/lib/product-set/examples'
import type { ProductTool } from '@opengencanvas/client/lib/product-set/tools'
import { cn } from '@opengencanvas/ui/lib/utils'
import { imageGeneratorMessages } from '@/i18n/messages/image-generator'
import { useToolMedia } from '@/lib/media/hooks/use-tool-media'

export function ProductExamples({ tool }: { tool: ProductTool }) {
  const media = useToolMedia()
  const examples = productExamples[tool].map((item) => ({
    ...item,
    inputs: item.inputs.map((file, index) => ({
      ...file,
      src: media(`example.${item.id}.input-${index + 1}`, file.src),
    })),
    outputs: item.outputs.map((file, index) => ({
      ...file,
      src: media(`example.${item.id}.output-${index + 1}`, file.src),
    })),
  }))
  const [index, setIndex] = useState(0)
  const [selected, setSelected] = useState<number | null>(null)
  const returnFocus = useRef<HTMLButtonElement | null>(null)
  const example = examples[index]
  const images = [...example.inputs, ...example.outputs]
  function open(image: ProductExampleImage, target: HTMLButtonElement) {
    returnFocus.current = target
    setSelected(images.indexOf(image))
  }
  const active = selected === null ? undefined : images[selected]
  return (
    <section aria-label="效果示例" className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-3 px-5 py-3">
        <span className="mr-auto text-soft">{example.name}</span>
        {examples.length > 1 && (
          <>
            <IconButton
              aria-label="上一个案例"
              onClick={() => setIndex((index + examples.length - 1) % examples.length)}
            >
              <ChevronLeft />
            </IconButton>
            <span className="text-soft tabular-nums">
              {index + 1}/{examples.length}
            </span>
            <IconButton
              aria-label="下一个案例"
              onClick={() => setIndex((index + 1) % examples.length)}
            >
              <ChevronRight />
            </IconButton>
          </>
        )}
        <Tooltip content={imageGeneratorMessages.productExampleNotice}>
          <IconButton aria-label="示例来源">
            <Info />
          </IconButton>
        </Tooltip>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">
        {tool === 'product-set' ? (
          <div className="mx-auto grid max-w-[720px] items-center gap-4 sm:grid-cols-[minmax(0,1fr)_20px_minmax(0,2fr)]">
            <ExampleImage image={example.inputs[0]} onOpen={open} />
            <ArrowRight aria-hidden className="mx-auto hidden size-3.5 text-soft sm:block" />
            <div className="grid grid-cols-2 gap-3">
              {example.outputs.map((image) => (
                <ExampleImage key={image.src} image={image} onOpen={open} />
              ))}
            </div>
          </div>
        ) : tool === 'detail-page' ? (
          <div className="grid items-start gap-4 sm:grid-cols-2 xl:grid-cols-[minmax(0,.7fr)_minmax(0,.8fr)_minmax(0,1.5fr)]">
            <div className="grid grid-cols-3 gap-3 sm:col-span-2 xl:col-span-1 xl:grid-cols-1">
              {example.inputs.map((image) => (
                <ExampleImage key={image.src} image={image} onOpen={open} />
              ))}
            </div>
            <ExampleImage image={example.outputs[0]} onOpen={open} />
            <div className="grid grid-cols-2 gap-3">
              {example.outputs.slice(1).map((image) => (
                <ExampleImage key={image.src} image={image} onOpen={open} />
              ))}
            </div>
          </div>
        ) : (
          <div
            className={cn(
              'grid items-start gap-4',
              tool === 'hot-seller-replicate' ? 'sm:grid-cols-3' : 'sm:grid-cols-2',
            )}
          >
            {images.map((image) => (
              <ExampleImage key={image.src} image={image} onOpen={open} />
            ))}
          </div>
        )}
        {examples.length > 1 && (
          <div role="group" aria-label="选择案例" className="mt-6 flex justify-center gap-2">
            {examples.map((item, position) => (
              <Button
                key={item.id}
                variant="ghost"
                aria-label={`查看${item.name}`}
                aria-pressed={position === index}
                onClick={() => setIndex(position)}
                pressScale={1}
                className={cn(
                  'size-14 overflow-hidden rounded-lg bg-surface-dim p-1 ring-1 ring-transparent',
                  position === index && 'ring-contrast/60',
                )}
              >
                <img
                  src={item.inputs[0].src}
                  alt=""
                  loading="lazy"
                  className="size-full object-contain"
                />
              </Button>
            ))}
          </div>
        )}
      </div>
      {active && (
        <Dialog.Root open onOpenChange={(value) => !value && setSelected(null)}>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-50 bg-black/80" />
            <Dialog.Content
              aria-describedby={undefined}
              onCloseAutoFocus={(event) => {
                event.preventDefault()
                returnFocus.current?.focus()
              }}
              onKeyDown={(event) => {
                if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
                  event.preventDefault()
                  setSelected(
                    (selected! + (event.key === 'ArrowRight' ? 1 : images.length - 1)) %
                      images.length,
                  )
                }
              }}
              className="fixed inset-x-3 inset-y-5 z-50 mx-auto flex max-w-6xl flex-col rounded-[var(--radius-dialog)] border border-border bg-popover text-sm text-foreground"
            >
              <div className="flex shrink-0 items-center gap-3 p-4">
                <Dialog.Title className="mr-auto">{active.label}</Dialog.Title>
                <IconButton
                  aria-label="上一张示例"
                  onClick={() => setSelected((selected! + images.length - 1) % images.length)}
                >
                  <ChevronLeft />
                </IconButton>
                <span className="text-soft tabular-nums">
                  {selected! + 1}/{images.length}
                </span>
                <IconButton
                  aria-label="下一张示例"
                  onClick={() => setSelected((selected! + 1) % images.length)}
                >
                  <ChevronRight />
                </IconButton>
                <Dialog.Close asChild>
                  <IconButton aria-label="关闭示例预览">
                    <X />
                  </IconButton>
                </Dialog.Close>
              </div>
              <div className="min-h-0 flex-1 overflow-auto p-4 pt-0">
                <img
                  src={active.src}
                  alt={active.label}
                  width={active.width}
                  height={active.height}
                  className="mx-auto h-auto max-w-full rounded-lg"
                />
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}
    </section>
  )
}

function ExampleImage({
  image,
  onOpen,
}: {
  image: ProductExampleImage
  onOpen: (image: ProductExampleImage, target: HTMLButtonElement) => void
}) {
  return (
    <figure className="min-w-0">
      <figcaption className="mb-2 text-soft">{image.label}</figcaption>
      <Button
        variant="ghost"
        aria-label={`放大示例：${image.label}`}
        pressScale={1}
        className="group relative block h-auto w-full overflow-hidden rounded-xl bg-surface-dim p-0"
        onClick={(event) => onOpen(image, event.currentTarget)}
      >
        <img
          src={image.src}
          alt={image.label}
          width={image.width}
          height={image.height}
          loading="lazy"
          decoding="async"
          className="h-auto w-full object-contain"
        />
        <Expand
          aria-hidden
          className="absolute right-3 bottom-3 size-3.5 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 motion-reduce:transition-none"
        />
      </Button>
    </figure>
  )
}
