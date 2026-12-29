import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { AddImageIcon } from '@opengencanvas/ui/components/icons/product-icons'
import { useDeferredValue, useRef, useState } from 'react'
import { Check, FolderOpen, History, Info, Search, Sparkles, Upload, X } from 'lucide-react'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { useImageStyles } from '@/lib/image-tool/hooks/use-image-styles'
import type { useImageToolReferences } from '@/lib/media/hooks/use-image-tool-references'
import { imageStyleCategories } from '@/lib/image-tool/styles'
import { cn } from '@opengencanvas/ui/lib/utils'
import { ReferenceMediaGrid } from './reference-media-grid'
import { ReferenceThumbnail } from '@/components/media/references/reference-thumbnail'
import type { ImageStyle } from '@opengencanvas/client/types/image-tool'

type View = 'styles' | 'history' | 'library' | 'upload'
const views = [
  ['history', '历史记录', History],
  ['upload', '上传', Upload],
  ['styles', '风格', Sparkles],
  ['library', '素材库', FolderOpen],
] as const
const sources = [
  ['all', '全部风格'],
  ['OpenGenCanvas', 'OpenGenCanvas'],
  ['MK Styles (adapted)', 'MK Styles'],
] as const

export function ImageStylePicker({
  value,
  onChange,
  disabled,
  userId,
  scopeId,
  references,
  limit,
}: {
  value?: ImageStyle
  onChange: (value: ImageStyle | undefined) => void
  disabled: boolean
  userId: string
  scopeId: string
  references: ReturnType<typeof useImageToolReferences>
  limit: number
}) {
  const [open, setOpen] = useState(false)
  const [view, setView] = useState<View>('styles')
  const [category, setCategory] = useState('all')
  const [source, setSource] = useState('all')
  const [search, setSearch] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)
  const deferredSearch = useDeferredValue(search).trim().toLowerCase()
  const query = useImageStyles()
  const referenceDisabled =
    disabled ||
    references.uploading ||
    references.failed.length > 0 ||
    references.assets.length >= limit
  const styles =
    query.data?.styles.filter(
      (style) =>
        (category === 'all' || style.category === category) &&
        (source === 'all' || style.sourceName === source) &&
        `${style.name} ${style.id}`.toLowerCase().includes(deferredSearch),
    ) ?? []
  function switchView(next: View) {
    setView(next)
    setSearch('')
  }
  const uploader = (
    <div
      onDragOver={(event) => {
        event.preventDefault()
      }}
      onDrop={(event) => {
        event.preventDefault()
        if (!referenceDisabled) references.addFiles(Array.from(event.dataTransfer.files))
      }}
      className="flex min-h-56 flex-1 flex-col items-center justify-center gap-5 rounded-xl border border-dashed border-border p-5"
    >
      {references.uploading ? (
        <Spinner aria-label="上传中" />
      ) : (
        <AddImageIcon aria-hidden className="size-12 text-muted-foreground" />
      )}
      <Button
        type="button"
        disabled={referenceDisabled}
        onClick={() => fileInput.current?.click()}
        className="w-full max-w-56"
      >
        <Upload className="size-3.5" />
        上传参考图
      </Button>
      {references.assets.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {references.assets.map((asset) => (
            <img
              key={asset.id}
              src={asset.url}
              alt="参考图"
              className="size-12 rounded-lg object-cover"
            />
          ))}
        </div>
      )}
      <FormError>{references.error || references.failed[0]?.error}</FormError>
    </div>
  )
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (next) switchView('styles')
        setOpen(next)
      }}
    >
      <ReferenceThumbnail
        removeLabel="移除风格"
        disabled={disabled}
        onRemove={value ? () => onChange(undefined) : undefined}
      >
        <Tooltip content="风格" side="top" arrow>
          <Dialog.Trigger asChild>
            <Button
              type="button"
              variant="ghost"
              disabled={disabled}
              aria-label={value ? `更换风格：${value.name}` : '选择风格'}
              className={cn(
                'relative flex size-16 flex-col gap-1 overflow-hidden rounded-lg border p-0 text-sm [&_svg]:size-3.5',
                value ? 'border-0 bg-transparent' : 'border-dashed border-border bg-surface-dim',
              )}
            >
              {value ? (
                <>
                  <img
                    src={value.previewUrl}
                    alt=""
                    className="absolute inset-0 size-full object-cover"
                  />
                  <span
                    aria-hidden
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-linear-to-t from-black/80 via-black/30 to-transparent"
                  />
                  <span className="absolute inset-x-0 bottom-1 truncate px-1 text-center text-sm leading-5 font-medium text-white">
                    {value.name}
                  </span>
                </>
              ) : (
                <>
                  <Sparkles />
                  <span>风格</span>
                </>
              )}
            </Button>
          </Dialog.Trigger>
        </Tooltip>
      </ReferenceThumbnail>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-3 z-50 flex flex-col gap-1 overflow-hidden rounded-[var(--radius-dialog)] bg-canvas p-1 text-sm text-foreground sm:inset-5 md:flex-row 2xl:inset-x-12"
        >
          <nav
            aria-label="参考来源"
            className="flex shrink-0 gap-1 overflow-x-auto rounded-xl bg-field p-3 md:w-48 md:flex-col md:gap-2 md:p-4 xl:w-52"
          >
            {views.map(([id, label, Icon]) => (
              <Button
                key={id}
                type="button"
                variant="ghost"
                aria-pressed={view === id}
                className={cn(
                  'h-10 shrink-0 justify-start gap-3 px-3 text-soft',
                  view === id && 'bg-contrast/10 text-contrast',
                )}
                onClick={() => switchView(id)}
              >
                <Icon className="size-3.5" />
                {label}
              </Button>
            ))}
          </nav>
          <main className="flex min-h-0 min-w-0 flex-1 flex-col rounded-xl bg-field">
            <header className="flex shrink-0 items-center gap-3 px-4 pt-4 pb-3 sm:px-5">
              <Dialog.Title className="mr-auto font-medium">
                {views.find(([id]) => id === view)?.[1]}
              </Dialog.Title>
              {value && view === 'styles' && (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={disabled}
                  onClick={() => {
                    onChange(undefined)
                    setOpen(false)
                  }}
                >
                  无风格
                </Button>
              )}
              <Dialog.Close asChild>
                <IconButton aria-label="关闭参考资料">
                  <X />
                </IconButton>
              </Dialog.Close>
            </header>
            {view === 'styles' && (
              <div className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-3 px-4 pb-4 sm:px-5">
                <div role="group" aria-label="风格来源" className="flex gap-1">
                  {sources.map(([id, label]) => (
                    <Button
                      type="button"
                      key={id}
                      variant="ghost"
                      aria-pressed={source === id}
                      className={cn(
                        'h-9 px-3 text-soft',
                        source === id && 'bg-contrast/10 text-contrast',
                      )}
                      onClick={() => setSource(id)}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
                <div
                  role="group"
                  aria-label="风格分类"
                  className="flex max-w-full gap-1 overflow-x-auto rounded-lg bg-surface-raised p-1 xl:ml-auto"
                >
                  {imageStyleCategories.map(([id, label]) => (
                    <Button
                      key={id}
                      type="button"
                      variant="ghost"
                      aria-pressed={category === id}
                      className={cn(
                        'h-8 shrink-0 px-3 text-soft',
                        category === id && 'bg-contrast/10 text-contrast',
                      )}
                      onClick={() => setCategory(id)}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
              </div>
            )}
            {(view === 'styles' || view === 'history') && (
              <label className="mx-4 mb-4 flex h-9 shrink-0 items-center gap-2 rounded-lg bg-surface-raised px-3 sm:mx-5">
                <Search aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                <Input
                  aria-label={view === 'styles' ? '搜索风格' : '搜索历史图片'}
                  placeholder="搜索"
                  value={search}
                  maxLength={100}
                  onChange={(event) => setSearch(event.target.value)}
                  className="w-full border-0 bg-transparent p-0 focus-visible:outline-none"
                />
              </label>
            )}
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-5 sm:px-5">
              {view === 'styles' ? (
                <>
                  <FormError>{query.error?.message}</FormError>
                  {query.isError && (
                    <Button variant="ghost" onClick={() => void query.refetch()}>
                      重新读取
                    </Button>
                  )}
                  {query.isPending ? (
                    <div className="grid h-64 place-items-center">
                      <Spinner aria-label="读取风格中" />
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-x-4 gap-y-5 lg:grid-cols-3 2xl:grid-cols-4">
                      {styles.map((style) => (
                        <div key={style.id} className="group relative min-w-0">
                          <Button
                            type="button"
                            variant="ghost"
                            pressScale={1}
                            disabled={disabled || query.isError}
                            aria-label={`选择风格：${style.name}`}
                            aria-pressed={value?.id === style.id}
                            onClick={() => {
                              onChange(style)
                              setOpen(false)
                            }}
                            className="flex h-auto w-full flex-col items-stretch gap-2 rounded-lg p-0 text-left hover:bg-transparent"
                          >
                            <span
                              className={cn(
                                'relative block aspect-square overflow-hidden rounded-xl bg-surface-raised ring-1 ring-contrast/10',
                                value?.id === style.id
                                  ? 'ring-2 ring-contrast/80'
                                  : 'group-hover:ring-contrast/30',
                              )}
                            >
                              <img
                                src={style.previewUrl}
                                alt=""
                                loading="lazy"
                                className="size-full object-cover"
                              />
                              {value?.id === style.id && (
                                <span className="absolute top-2 right-2 grid size-6 place-items-center rounded-full bg-black/65">
                                  <Check className="size-3.5" />
                                </span>
                              )}
                            </span>
                            <span className="truncate py-1 pr-9 text-sm">{style.name}</span>
                          </Button>
                          <span className="absolute right-0 bottom-0 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">
                            <Tooltip
                              content={`${style.sourceName} · ${style.license}${style.originalName ? ` · ${style.originalName}` : ''}`}
                            >
                              <IconButton
                                aria-label={`${style.name}来源`}
                                tooltipDisabled
                                className="size-8 text-muted-foreground"
                              >
                                <Info />
                              </IconButton>
                            </Tooltip>
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  {!query.isPending && !query.isError && !styles.length && (
                    <div className="grid h-64 place-items-center">
                      <Search
                        aria-label="没有匹配的风格"
                        className="size-12 text-muted-foreground"
                      />
                    </div>
                  )}
                </>
              ) : view === 'upload' ? (
                uploader
              ) : (
                <ReferenceMediaGrid
                  key={view}
                  userId={userId}
                  scopeId={scopeId}
                  mode={view}
                  search={deferredSearch}
                  disabled={referenceDisabled}
                  selected={references.assets}
                  onSelect={(asset) => {
                    references.addAsset(asset)
                    setOpen(false)
                  }}
                />
              )}
            </div>
          </main>
          {view !== 'upload' && (
            <aside
              aria-label="上传参考图"
              className="hidden w-60 shrink-0 rounded-xl bg-inset p-3 xl:flex"
            >
              {uploader}
            </aside>
          )}
          <input
            ref={fileInput}
            type="file"
            multiple
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            aria-label="上传参考图片"
            onChange={(event) => {
              if (!referenceDisabled) references.addFiles(Array.from(event.target.files ?? []))
              event.target.value = ''
            }}
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
