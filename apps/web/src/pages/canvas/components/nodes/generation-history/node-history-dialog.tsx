import { useState } from 'react'
import { Check, Download, Loader2, Star, X } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { cn } from '@opengencanvas/ui/lib/utils'
import { canvasMessages } from '@/i18n/messages/canvas'
import type { CanvasNodeGenerationBatch, CanvasNodeGenerationHistory } from '@/types/canvas'
import { CardCoverFlow } from './card-cover-flow'
import { HistoryAudio } from './history-audio'
import { HistoryTimeline } from './history-timeline'
import { resolveHistorySelection } from './utils/history-selection'

const t = canvasMessages.nodeHistory

export default function NodeHistoryDialog({
  name,
  kind,
  versions,
  currentId,
  totals,
  loading,
  error,
  applying,
  applyError,
  canApply,
  hasMore,
  onMore,
  onRetry,
  onApply,
  onClose,
  onRestoreFocus,
}: {
  name: string
  kind: CanvasNodeGenerationHistory['kind']
  versions: CanvasNodeGenerationBatch[]
  currentId?: string
  totals?: Pick<CanvasNodeGenerationHistory, 'totalBatches' | 'totalAssets'>
  loading: boolean
  error: boolean
  applying: boolean
  applyError: string
  canApply: boolean
  hasMore: boolean
  onMore: () => void
  onRetry: () => void
  onApply: (version: CanvasNodeGenerationBatch, assetId: string) => Promise<void>
  onClose: () => void
  onRestoreFocus: () => void
}) {
  const [selected, setSelected] = useState<string>()
  const { groups, group, entries, activeIndex, entry } = resolveHistorySelection(
    versions,
    selected ?? currentId,
  )
  const asset = entry?.asset
  const version = entry?.version
  const isPrimary = !!asset && asset.id === currentId
  const parameters = version?.parameters
  const summary = [
    parameters?.resolution,
    parameters?.ratio ?? parameters?.aspectRatio ?? parameters?.aspect_ratio,
    parameters?.size,
  ]
    .filter((value): value is string => typeof value === 'string' && !!value)
    .join(' · ')
  const selectEntry = (index: number) => setSelected(entries[index]?.asset.id)

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="z-[100] overscroll-contain bg-black/60 backdrop-blur-sm" />
        <Dialog.Content
          className={cn(
            Dialog.centeredContentClassName,
            'nodrag nopan nowheel max-h-[96dvh] max-w-7xl sm:w-[calc(100%-4rem)]',
          )}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            onRestoreFocus()
          }}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
          onWheel={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
        >
          <header className="relative flex shrink-0 flex-col items-start gap-2 px-6 pt-6 pr-20 pb-5">
            <Dialog.Title className="sr-only">{t.title}</Dialog.Title>
            <span className="max-w-full truncate text-sm font-semibold">{name}</span>
            <div className="flex flex-wrap gap-2 text-sm text-muted-foreground">
              <span>{version?.modelName}</span>
              <span>{summary}</span>
            </div>
            <Dialog.Description className="sr-only">
              {totals ? t.summary(totals.totalBatches, totals.totalAssets) : t.loading}
            </Dialog.Description>
          </header>
          <Dialog.Close asChild>
            <Button
              aria-label={t.close}
              size="icon"
              variant="ghost"
              className="absolute top-4 right-4 z-[102] size-11 rounded-full bg-secondary/60 hover:bg-surface-hover"
            >
              <X className="size-3.5" aria-hidden />
            </Button>
          </Dialog.Close>
          {error && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-center gap-3 px-6 py-4 text-sm text-destructive"
            >
              {t.loadError}
              <Button size="sm" variant="outline" onClick={onRetry} disabled={loading}>
                {t.retry}
              </Button>
            </div>
          )}
          {!asset && loading && (
            <div
              role="status"
              className="flex min-h-64 items-center justify-center gap-3 text-sm text-soft"
            >
              <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden />
              {t.loading}
            </div>
          )}
          {!asset && !loading && !error && (
            <div className="grid min-h-64 place-items-center text-sm text-muted-foreground">
              {t.empty}
            </div>
          )}
          {asset && version && (
            <div className="relative flex min-h-0 flex-col overflow-y-auto overscroll-contain">
              <div className="flex min-w-0 flex-1 flex-col">
                <CardCoverFlow
                  key={group?.id}
                  compact={kind === 'audio'}
                  items={entries.map(({ asset: item }, index) => ({
                    asset: item,
                    title: t.position({ current: index + 1, total: entries.length }),
                  }))}
                  activeIndex={activeIndex}
                  onSelect={selectEntry}
                />
                {kind === 'audio' && (
                  <HistoryAudio
                    key={asset.id}
                    asset={asset}
                    label={t.audio}
                    hasPrevious={activeIndex > 0}
                    hasNext={activeIndex < entries.length - 1}
                    onPrevious={() => selectEntry(activeIndex - 1)}
                    onNext={() => selectEntry(activeIndex + 1)}
                  />
                )}
                {applyError && (
                  <p role="alert" className="px-4 text-center text-sm text-warning">
                    {applyError}
                  </p>
                )}
                <footer className="flex flex-wrap items-center justify-center gap-3 px-6 pt-2 pb-6">
                  {isPrimary ? (
                    <span
                      role="status"
                      className="inline-flex h-12 items-center gap-2 rounded-full bg-secondary/40 px-8 text-sm text-soft"
                    >
                      <Check className="size-3.5" aria-hidden />
                      {t.current[kind]}
                    </span>
                  ) : (
                    <Button
                      size="lg"
                      className="min-w-48 rounded-full px-8"
                      disabled={!canApply || applying}
                      aria-busy={applying}
                      onClick={() => void onApply(version, asset.id)}
                    >
                      {applying ? (
                        <Loader2
                          className="size-3.5 animate-spin motion-reduce:animate-none"
                          aria-hidden
                        />
                      ) : (
                        <Star className="size-3.5" aria-hidden />
                      )}
                      {t.primary[kind]}
                    </Button>
                  )}
                  <Button
                    size="lg"
                    variant="outline"
                    className="min-w-36 rounded-full bg-transparent px-8"
                    onClick={() => {
                      const link = document.createElement('a')
                      link.href = `${asset.url}?download=1`
                      link.download = ''
                      link.click()
                    }}
                  >
                    <Download className="size-3.5" aria-hidden />
                    {t.download}
                  </Button>
                  {hasMore && (
                    <Button size="sm" variant="ghost" disabled={loading} onClick={onMore}>
                      {t.more}
                    </Button>
                  )}
                </footer>
              </div>
              {groups.length > 1 && (
                <HistoryTimeline
                  groups={groups}
                  selectedId={group?.id}
                  onSelect={(id) =>
                    setSelected(groups.find((item) => item.id === id)?.entries[0]?.asset.id)
                  }
                />
              )}
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
