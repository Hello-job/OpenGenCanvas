import { useState } from 'react'
import { Check, X } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { cn } from '@opengencanvas/ui/lib/utils'
import type { CreativeSkill } from '@opengencanvas/client/types/agent'

export function SkillStylePicker({
  skill,
  value,
  onChange,
  disabled,
  onClose,
}: {
  skill?: CreativeSkill
  value?: string
  onChange: (id?: string) => void
  disabled: boolean
  onClose: () => void
}) {
  const [previewId, setPreviewId] = useState(value)
  const styles = skill?.styles ?? []
  if (!styles.length) return null
  const selected = styles.find((style) => style.id === previewId) ?? styles[0]
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[1200] bg-black/60" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed top-1/2 left-1/2 z-[1201] flex max-h-[85dvh] w-[calc(100vw-2rem)] max-w-4xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[var(--radius-dialog)] border border-border bg-popover text-foreground shadow-panel"
        >
          <div className="flex shrink-0 items-center justify-between border-b border-line px-4 py-3">
            <Dialog.Title>{skill?.name}</Dialog.Title>
            <Dialog.Close asChild>
              <IconButton aria-label="关闭技能设置">
                <X />
              </IconButton>
            </Dialog.Close>
          </div>
          <div className="min-h-0 overflow-y-auto overscroll-contain p-4">
            <div className="grid auto-rows-max grid-cols-2 gap-3 md:grid-cols-3" aria-label="风格">
              {styles.map((style) => (
                <Button
                  key={style.id}
                  variant="outline"
                  pressScale={1}
                  disabled={disabled}
                  aria-label={`选择${style.name}`}
                  aria-pressed={selected.id === style.id}
                  className={cn(
                    'h-auto flex-col items-stretch gap-0 overflow-hidden p-0 text-left',
                    selected.id === style.id && 'border-foreground',
                  )}
                  onClick={() => {
                    setPreviewId(style.id)
                  }}
                >
                  <img
                    src={style.coverUrl}
                    alt={style.name}
                    className="aspect-[3/2] w-full shrink-0 bg-muted object-contain"
                  />
                  <span className="flex shrink-0 items-center justify-between gap-2 px-3 py-2.5">
                    {style.name}
                    {selected.id === style.id && <Check className="size-3.5" />}
                  </span>
                </Button>
              ))}
            </div>
            <div
              className="mt-4 grid grid-cols-1 gap-3 min-[480px]:grid-cols-2"
              aria-label={`${selected.name}参考图`}
            >
              {selected.images.map((image) => (
                <figure key={image.id} className="overflow-hidden rounded-lg border border-line">
                  <img
                    src={image.url}
                    alt={`${selected.name} · ${image.role}`}
                    className="aspect-square w-full bg-muted object-contain"
                  />
                  <figcaption className="px-3 py-2 text-sm">{image.role}</figcaption>
                </figure>
              ))}
            </div>
          </div>
          <div className="flex shrink-0 justify-end gap-2 border-t border-line p-3">
            <Button
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() => {
                onChange(undefined)
                onClose()
              }}
            >
              不使用风格
            </Button>
            <Button
              size="sm"
              disabled={disabled}
              onClick={() => {
                onChange(selected.id)
                onClose()
              }}
            >
              使用技能
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
