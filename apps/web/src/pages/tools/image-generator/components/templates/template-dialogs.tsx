import type { ComponentProps } from 'react'
import { Search, X } from 'lucide-react'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import type { ImageTemplate } from '@opengencanvas/client/types/image-creations'
import { TemplateGallery } from './template-gallery'
import { freeImageTemplate } from '@/lib/image-creations'
import { ProductExamples } from '@/pages/tools/product-set'
import { imageGeneratorMessages } from '@/i18n/messages/image-generator'
import { mediaWorkspaceMessages } from '@/i18n/messages/media-workspace'

export function TemplatePickerDialog({
  open,
  onOpenChange,
  search,
  onSearch,
  disabled,
  onSelect,
  gallery,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  search: string
  onSearch: (value: string) => void
  disabled: boolean
  onSelect: (template: ImageTemplate) => void
  gallery: Omit<
    ComponentProps<typeof TemplateGallery>,
    'sidebar' | 'disabled' | 'search' | 'onSelect'
  >
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-4 z-50 flex min-w-0 flex-col overflow-hidden rounded-[var(--radius-dialog)] border border-border bg-popover text-sm"
        >
          <div className="flex flex-wrap items-center gap-3 p-4">
            <Dialog.Title className="mr-auto font-medium">
              {mediaWorkspaceMessages.templates}
            </Dialog.Title>
            <Button
              variant="secondary"
              disabled={disabled}
              onClick={() => onSelect(freeImageTemplate)}
            >
              {imageGeneratorMessages.freeCreation}
            </Button>
            <div className="relative order-last w-full sm:order-none sm:w-60">
              <Search className="pointer-events-none absolute top-3 left-3 size-3.5 text-soft" />
              <Input
                aria-label={imageGeneratorMessages.searchTemplates}
                placeholder={imageGeneratorMessages.searchTemplates}
                value={search}
                onChange={(event) => onSearch(event.target.value)}
                className="pl-9"
              />
            </div>
            <Dialog.Close asChild>
              <IconButton aria-label={imageGeneratorMessages.closeTemplates}>
                <X />
              </IconButton>
            </Dialog.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-hidden">
            <TemplateGallery
              sidebar
              {...gallery}
              disabled={disabled}
              search={search}
              onSelect={onSelect}
            />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

export function TemplateExamplesDialog({
  examples,
  disabled,
  onClose,
  onCreate,
}: {
  examples?: ImageTemplate
  disabled: boolean
  onClose: () => void
  onCreate?: (template: ImageTemplate) => void
}) {
  return (
    <Dialog.Root open={!!examples} onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-4 z-50 flex flex-col overflow-hidden rounded-[var(--radius-dialog)] border border-border bg-popover text-sm"
        >
          <div className="flex items-center justify-between p-4">
            <Dialog.Title>{examples?.name}</Dialog.Title>
            {examples && onCreate && (
              <Button
                variant="secondary"
                size="sm"
                className="mr-2 ml-auto"
                disabled={disabled}
                onClick={() => onCreate(examples)}
              >
                {imageGeneratorMessages.createWithTemplate}
              </Button>
            )}
            <Dialog.Close asChild>
              <IconButton aria-label={imageGeneratorMessages.closeExamples}>
                <X />
              </IconButton>
            </Dialog.Close>
          </div>
          {examples?.productTool && <ProductExamples tool={examples.productTool} />}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
