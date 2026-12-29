import { useState } from 'react'
import { List, Plus, Search, FolderUp, Grid2x2 } from 'lucide-react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Input, Select } from '@opengencanvas/ui/components/ui/input'
import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { editorCopy as copy, videoEditorMessages as m } from '@/i18n/messages/video-editor'
import { listMediaAssets } from '@/services/api/media-assets'
import type { MediaKind } from '@/types/media'
import type { VideoEditorSource } from '@/components/video-editor/types'
import { VideoEditorMediaGrid, type MediaGridActions } from './video-editor-media-grid'

export function MediaPanel({
  sources,
  scopeId,
  openPicker,
  uploadLabel = m.uploadMedia,
  ...actions
}: MediaGridActions & {
  sources: VideoEditorSource[]
  scopeId?: string
  openPicker: () => void
  uploadLabel?: string
}) {
  const [library, setLibrary] = useState(false)
  const [kind, setKind] = useState<MediaKind>('video')
  const [list, setList] = useState(false)
  const [search, setSearch] = useState('')
  const history = useInfiniteQuery({
    queryKey: ['timeline-media', scopeId, kind],
    enabled: library && !!scopeId,
    queryFn: ({ pageParam, signal }) => listMediaAssets(scopeId!, kind, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    retry: false,
  })
  const entries: VideoEditorSource[] = library
    ? (history.data?.pages.flatMap((page) =>
        page.items
          .filter(({ asset }) => asset.contentType !== 'image/svg+xml')
          .map(({ asset, kind }) => ({
            asset,
            id: asset.id,
            kind,
            label: m[kind] + ' · ' + asset.createdAt.slice(0, 10) + ' · ' + asset.id.slice(0, 6),
            url: asset.url,
          })),
      ) ?? [])
    : sources
  const items = entries
    .filter((item) => item.label.toLowerCase().includes(search.trim().toLowerCase()))
    .map((item) => ({ ...item, identity: item.id }))
  const View = list ? Grid2x2 : List
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-11 items-center gap-1 border-b border-line px-3">
        {scopeId ? (
          ([false, true] as const).map((tab) => (
            <Button
              key={String(tab)}
              variant="ghost"
              size="sm"
              aria-pressed={library === tab}
              onClick={() => {
                setLibrary(tab)
                setSearch('')
              }}
              className="px-2 text-[13px] aria-pressed:bg-accent aria-pressed:text-foreground"
            >
              {tab ? m.assetLibrary : copy.projectMedia}
            </Button>
          ))
        ) : (
          <span className="px-1 font-medium">{copy.files}</span>
        )}
        <Button
          variant="ghost"
          size="icon"
          className="ml-auto shrink-0"
          aria-label={list ? m.gridView : m.listView}
          onClick={() => setList(!list)}
        >
          <View className="size-4" />
        </Button>
      </div>
      {(library || sources.length > 0) && (
        <div className="flex items-center gap-2 px-3 pt-3">
          {library && (
            <Select
              aria-label={m.canvasMediaFilter}
              value={kind}
              onChange={(e) => setKind(e.currentTarget.value as MediaKind)}
              className="h-8 px-1.5 text-xs"
            >
              {['video', 'image', 'audio'].map((kind) => (
                <option key={kind} value={kind}>
                  {m[kind]}
                </option>
              ))}
            </Select>
          )}
          <div className="relative min-w-0 flex-1">
            <Search className="absolute top-2.5 left-2.5 size-3.5 text-muted-foreground" />
            <Input
              type="search"
              data-editor-search
              aria-label={copy.search}
              placeholder={copy.search}
              value={search}
              onChange={(e) => setSearch(e.currentTarget.value)}
              className="h-8 w-full pl-8 text-[13px]"
            />
          </div>
          {!library && (
            <Button
              variant="secondary"
              size="icon"
              aria-label={uploadLabel}
              title={uploadLabel}
              disabled={actions.disabled}
              onClick={openPicker}
            >
              <Plus className="size-4" />
            </Button>
          )}
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-auto overscroll-contain p-3">
        {!library && !sources.length ? (
          <Button
            variant="ghost"
            className="flex h-full min-h-20 w-full flex-col gap-3 rounded-content border border-dashed border-border-strong bg-tool-fill hover:border-selection"
            onClick={openPicker}
            disabled={actions.disabled}
          >
            <FolderUp className="size-6" strokeWidth={1.5} />
            <span>{uploadLabel}</span>
          </Button>
        ) : (
          <VideoEditorMediaGrid items={items} {...actions} listView={list} />
        )}
        {library && history.isLoading && (
          <Spinner aria-label={m.loading} className="mx-auto mt-4" />
        )}
        {library && history.isError ? (
          <Button size="sm" variant="ghost" onClick={() => void history.refetch()}>
            {m.libraryFailed} · {m.libraryRetry}
          </Button>
        ) : !items.length && (search || (library && !history.isLoading)) ? (
          <p className="py-4 text-center text-muted-foreground">{m.noCanvasMediaMatches}</p>
        ) : null}
        {library && history.hasNextPage && (
          <Button
            size="sm"
            className="mt-3 w-full"
            variant="secondary"
            disabled={history.isFetching}
            onClick={() => void history.fetchNextPage()}
          >
            {m.libraryMore}
          </Button>
        )}
      </div>
    </div>
  )
}
