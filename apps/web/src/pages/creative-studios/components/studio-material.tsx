import { useRef, useState, type ReactNode } from 'react'
import { FolderOpen, ImagePlus, Upload, X } from 'lucide-react'
import { ImageLibraryDialog } from '@/components/platform/image-library-dialog'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import type { useImageToolReferences } from '@/lib/media/hooks/use-image-tool-references'
import { cn } from '@opengencanvas/ui/lib/utils'

export function StudioMaterial({
  label,
  refs,
  userId,
  scopeId,
  disabled,
  icon,
}: {
  label: string
  refs: ReturnType<typeof useImageToolReferences>
  userId: string
  scopeId: string
  disabled: boolean
  icon?: ReactNode
}) {
  const input = useRef<HTMLInputElement>(null)
  const [library, setLibrary] = useState(false)
  const asset = refs.assets[0]
  return (
    <div className="relative size-16 shrink-0 sm:size-24">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            disabled={disabled || refs.uploading || !!refs.failed.length}
            aria-label={label}
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes('Files')) e.preventDefault()
            }}
            onDrop={(e) => {
              e.preventDefault()
              if (!disabled && !asset) refs.addFiles(Array.from(e.dataTransfer.files))
            }}
            className="relative flex size-full flex-col items-center justify-center gap-2 overflow-hidden rounded-xl bg-secondary text-sm text-soft hover:bg-surface-hover"
          >
            {asset ? (
              <img
                alt={label}
                src={asset.url}
                className="absolute inset-0 size-full object-cover"
              />
            ) : (
              (icon ?? <ImagePlus className="size-3.5" />)
            )}
            <span
              className={cn(
                asset &&
                  'absolute inset-x-0 bottom-0 bg-linear-to-t from-black/85 to-transparent pt-5 pb-2 text-white',
              )}
            >
              {refs.uploading ? '上传中…' : label}
            </span>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem disabled={!!asset} onSelect={() => input.current?.click()}>
            <Upload />
            从本地上传
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setLibrary(true)}>
            <FolderOpen />
            从素材库选择
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {asset && (
        <IconButton
          type="button"
          aria-label={'移除' + label}
          disabled={disabled}
          onClick={() => refs.remove(asset.id)}
          className="absolute top-0 right-0 size-8 bg-black/60 text-white"
        >
          <X />
        </IconButton>
      )}
      <input
        hidden
        type="file"
        accept="image/jpeg,image/png,image/webp"
        ref={input}
        aria-label={'上传' + label}
        onChange={(e) => {
          if (e.target.files) refs.addFiles(Array.from(e.target.files))
          e.target.value = ''
        }}
      />
      <ImageLibraryDialog
        open={library}
        onOpenChange={setLibrary}
        disabled={disabled}
        userId={userId}
        scopeId={scopeId}
        onPick={(a) => refs.replace([a])}
      />
    </div>
  )
}
export function MaterialErrors({
  refs,
  disabled = false,
}: {
  refs: ReturnType<typeof useImageToolReferences>
  disabled?: boolean
}) {
  return (
    <>
      <FormError>{refs.error || refs.failed[0]?.error}</FormError>
      {refs.failed.length > 0 && (
        <div className="flex gap-2">
          <Button size="sm" disabled={disabled} onClick={refs.retry}>
            重试上传
          </Button>
          <Button size="sm" variant="ghost" disabled={disabled} onClick={refs.dismissFailed}>
            取消上传
          </Button>
        </div>
      )}
    </>
  )
}
