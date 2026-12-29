import { mediaReferenceMessages } from '@/i18n/messages/media-references'
import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { ImageLibraryDialog } from '@/components/platform/image-library-dialog'
import { AddImageIcon } from '@opengencanvas/ui/components/icons/product-icons'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu'
import { useRef, useState, type ReactNode } from 'react'
import { FolderOpen, Star, RotateCcw, X } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import type { useImageToolReferences } from '@/lib/media/hooks/use-image-tool-references'
import { ReferenceThumbnail } from './reference-thumbnail'

export function ImageToolReferences({
  userId,
  scopeId,
  references,
  limit,
  disabled,
  styleControl,
  label = mediaReferenceMessages.referenceMaterials,
  product = false,
  primaryReference = false,
  uploadLabel,
  inlineUpload = false,
  onPresets,
  exclude = [],
}: {
  uploadLabel?: string
  inlineUpload?: boolean
  onPresets?: () => void
  exclude?: string[]
  styleControl: ReactNode
  label?: string
  product?: boolean
  primaryReference?: boolean
  userId: string
  scopeId: string
  references: ReturnType<typeof useImageToolReferences>
  limit: number
  disabled: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const [library, setLibrary] = useState(false)
  const full = references.assets.length >= limit || references.failed.length > 0
  return (
    <section aria-label={label} className="flex flex-col gap-2">
      {(!uploadLabel || inlineUpload || references.assets.length > 0) && (
        <div className="flex items-center justify-between text-muted-foreground">
          <span>{label}</span>
          {limit > 0 && (
            <span>
              {references.assets.length}/{limit}
            </span>
          )}
        </div>
      )}
      <div
        className="relative flex flex-wrap gap-2"
        onDragOver={(event) => {
          if (product && event.dataTransfer.types.includes('Files')) event.preventDefault()
        }}
        onDrop={(event) => {
          if (!product || !event.dataTransfer.types.includes('Files')) return
          event.preventDefault()
          if (!disabled && !full && !references.uploading)
            references.addFiles(Array.from(event.dataTransfer.files))
        }}
      >
        {styleControl}
        {references.assets.map((asset, index) => (
          <ReferenceThumbnail
            key={asset.id}
            removeLabel={mediaReferenceMessages.removeImage}
            disabled={disabled || references.uploading}
            onRemove={() => references.remove(asset.id)}
          >
            <img
              src={asset.url}
              alt={
                primaryReference
                  ? index === 0
                    ? mediaReferenceMessages.primaryProductImage
                    : mediaReferenceMessages.additionalImage(index)
                  : mediaReferenceMessages.referenceImage
              }
              className="size-full rounded-lg object-cover"
            />
            {primaryReference &&
              (index === 0 ? (
                <span className="pointer-events-none absolute bottom-0 left-0 rounded-tr-lg rounded-bl-lg bg-black/75 px-1.5 text-sm text-white">
                  {mediaReferenceMessages.primaryImage}
                </span>
              ) : (
                <Tooltip content={mediaReferenceMessages.setPrimaryImage}>
                  <IconButton
                    type="button"
                    aria-label={mediaReferenceMessages.setAdditionalImageAsPrimary(index)}
                    disabled={disabled || references.uploading || references.failed.length > 0}
                    onClick={() =>
                      references.replace([
                        asset,
                        ...references.assets.filter((item) => item.id !== asset.id),
                      ])
                    }
                    className="absolute bottom-0 left-0 size-8 rounded-lg bg-black/75 text-white opacity-0 group-focus-within/reference:opacity-100 group-hover/reference:opacity-100 [@media(hover:none)]:opacity-100"
                  >
                    <Star />
                  </IconButton>
                </Tooltip>
              ))}
          </ReferenceThumbnail>
        ))}
        {(limit > 0 || uploadLabel) &&
          !(uploadLabel && references.assets.length >= limit && references.assets.length > 0) &&
          (references.uploading ? (
            <div
              role="status"
              aria-label={mediaReferenceMessages.uploading}
              className="grid size-16 place-items-center rounded-lg border border-dashed border-border"
            >
              <Spinner aria-hidden />
            </div>
          ) : inlineUpload && references.assets.length === 0 ? (
            <div className="flex min-h-32 w-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-line bg-tool-fill">
              <AddImageIcon aria-hidden className="size-3.5 text-soft" />
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={disabled || full || limit === 0}
                  onClick={() => input.current?.click()}
                >
                  {mediaReferenceMessages.uploadFromDevice}
                </Button>
                <span aria-hidden className="text-soft">
                  /
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={disabled || full || limit === 0}
                  onClick={() => setLibrary(true)}
                >
                  {mediaReferenceMessages.chooseFromLibrary}
                </Button>
              </div>
            </div>
          ) : product ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={disabled || full || limit === 0}
                  aria-label={uploadLabel ?? mediaReferenceMessages.addProductImage}
                  className={
                    references.assets.length
                      ? 'size-16 rounded-lg border border-dashed border-border p-0'
                      : uploadLabel
                        ? 'flex min-h-[150px] w-full flex-col justify-center gap-2 rounded-2xl border border-dashed border-line bg-tool-fill data-[state=open]:border-border-strong'
                        : 'flex h-28 w-full flex-col gap-2 rounded-xl border border-dashed border-border bg-field'
                  }
                >
                  {uploadLabel && !references.assets.length ? (
                    <span className="grid size-12 place-items-center rounded-full border border-line bg-secondary">
                      <AddImageIcon aria-hidden className="size-3.5" />
                    </span>
                  ) : (
                    <AddImageIcon aria-hidden className="size-3.5" />
                  )}
                  {!references.assets.length &&
                    (uploadLabel ?? mediaReferenceMessages.addProductImage)}
                  {onPresets && !references.assets.length && <span aria-hidden className="h-5" />}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="center">
                <DropdownMenuItem onSelect={() => input.current?.click()}>
                  <AddImageIcon />
                  {mediaReferenceMessages.uploadFromDevice}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setLibrary(true)}>
                  <FolderOpen />
                  {mediaReferenceMessages.addFromLibrary}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <>
              <Button
                type="button"
                variant="ghost"
                aria-label={mediaReferenceMessages.uploadReferenceImage}
                disabled={disabled || full || limit === 0}
                onClick={() => input.current?.click()}
                className="size-16 rounded-lg border border-dashed border-border bg-surface-dim p-0 [&_svg]:size-3.5"
              >
                <AddImageIcon />
              </Button>
              <IconButton
                aria-label={mediaReferenceMessages.addFromLibrary}
                disabled={disabled || full || limit === 0}
                onClick={() => setLibrary(true)}
                className="size-16 border border-dashed border-border bg-surface-dim"
              >
                <FolderOpen className="size-3.5" />
              </IconButton>
            </>
          ))}
        {onPresets && !references.assets.length && !references.uploading && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onPresets}
            className="absolute bottom-2 left-1/2 -translate-x-1/2 whitespace-nowrap text-muted-foreground"
          >
            {mediaReferenceMessages.chooseEffectPreset}
          </Button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        multiple={limit !== 1}
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        aria-label={mediaReferenceMessages.uploadReferencePicture}
        onChange={(event) => {
          references.addFiles(Array.from(event.target.files ?? []))
          event.target.value = ''
        }}
      />
      <FormError>{references.error}</FormError>
      {references.failed.length > 0 && (
        <div className="space-y-2">
          <FormError>{references.failed[0].error}</FormError>
          <div className="flex gap-1">
            <Button
              type="button"
              variant="ghost"
              disabled={disabled || references.uploading}
              onClick={references.retry}
            >
              <RotateCcw className="size-3.5" />
              {mediaReferenceMessages.retryUpload}
            </Button>
            <IconButton
              aria-label={mediaReferenceMessages.cancelFailedUpload}
              onClick={references.dismissFailed}
            >
              <X />
            </IconButton>
          </div>
        </div>
      )}
      <ImageLibraryDialog
        open={library}
        onOpenChange={setLibrary}
        scopeId={scopeId}
        userId={userId}
        onPick={references.addAsset}
        disabled={disabled}
        exclude={[...exclude, ...references.assets.map((asset) => asset.id)]}
      />
    </section>
  )
}
