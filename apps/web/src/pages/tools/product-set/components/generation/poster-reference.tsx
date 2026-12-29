import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { useRef, useState } from 'react'
import { X } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import type { useImageToolReferences } from '@/lib/media/hooks/use-image-tool-references'
import { ImageToolReferences } from '@/components/media/references/image-reference-picker'
import { PresetGallery } from '@/pages/tools/image-remake/preset-gallery'
import {
  presetImage,
  posterPresets,
  type RemakePreset,
} from '@opengencanvas/client/lib/image-presets'
import { useToolMedia } from '@/lib/media/hooks/use-tool-media'

export function PosterReference({
  userId,
  scopeId,
  disabled,
  references,
}: {
  userId: string
  scopeId: string
  disabled: boolean
  references: ReturnType<typeof useImageToolReferences>
}) {
  const media = useToolMedia()
  const presetSource = (preset: RemakePreset) =>
    media(`example.product-set.poster.${preset.id}`, presetImage(preset))
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const active = useRef(false)
  async function choose(preset: RemakePreset) {
    if (disabled || active.current || references.uploading) return
    active.current = true
    setLoading(true)
    setError('')
    try {
      const response = await fetch(presetSource(preset))
      if (!response.ok) throw new Error('预设图片读取失败，请重新选择')
      const blob = await response.blob()
      const file = new File([blob], preset.id, { type: blob.type })
      await references.replaceFile(file)
      setOpen(false)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '预设图片读取失败')
    } finally {
      active.current = false
      setLoading(false)
    }
  }
  return (
    <div className="space-y-2">
      <ImageToolReferences
        product
        userId={userId}
        scopeId={scopeId}
        label="构图参考图"
        uploadLabel="添加参考海报"
        references={references}
        limit={1}
        disabled={disabled}
        styleControl={null}
        onPresets={() => setOpen(true)}
      />
      {references.assets.length > 0 && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={disabled || references.uploading}
          onClick={() => setOpen(true)}
        >
          更换效果预设
        </Button>
      )}
      <Dialog.Root open={open} onOpenChange={(next) => !active.current && setOpen(next)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70" />
          <Dialog.Content
            aria-describedby={undefined}
            className="fixed inset-3 z-50 mx-auto flex max-w-4xl flex-col rounded-[var(--radius-dialog)] border border-line bg-card p-3 sm:inset-8"
          >
            <div className="flex items-center justify-between px-2 pb-2">
              <Dialog.Title className="flex items-center gap-2">
                选择效果预设
                {loading && <Spinner role="status" aria-label="载入参考海报" />}
              </Dialog.Title>
              <Dialog.Close asChild>
                <IconButton disabled={loading} aria-label="关闭效果预设">
                  <X />
                </IconButton>
              </Dialog.Close>
            </div>
            <FormError>{error}</FormError>
            <PresetGallery
              title="参考海报"
              uniform
              presets={posterPresets}
              disabled={loading || disabled}
              source={presetSource}
              choose={(preset) => void choose(preset)}
            />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  )
}
