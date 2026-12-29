import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { useContext, useRef, useState } from 'react'
import { useStore } from 'zustand'
import { useQuery } from '@tanstack/react-query'
import { Palette, Search, Maximize2, Minimize2, X, Check, Unlink, Star } from 'lucide-react'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { cn } from '@opengencanvas/ui/lib/utils'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import {
  PersistenceContext,
  useCanvasEditor,
  useCanvasNodeWritable,
} from '@/pages/canvas/components/context'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import { Tabs, TabsList, TabsTrigger } from '@opengencanvas/ui/components/ui/beui/tabs'
import {
  getImageStyles,
  getStyleLibrary,
  updateStyleLibrary,
} from '@/lib/image-tool/services/image-tool'

type Style = Awaited<ReturnType<typeof getImageStyles>>['styles'][number]

export function ImageStyleControl({ node }: { node: CanvasNode }) {
  const editor = useCanvasEditor(),
    writable = useCanvasNodeWritable(node.id),
    [open, setOpen] = useState(false)
  const [detail, setDetail] = useState<Style>()
  const persistence = useContext(PersistenceContext)
  const working = useRef(false)
  const [busy, setBusy] = useState(false)
  const [view, setView] = useState('gallery')
  const library = useQuery({
    queryKey: [...editor.modelsKey, 'style-library'],
    enabled: open,
    queryFn: ({ signal }) => getStyleLibrary(signal),
  })
  const entries = library.data?.entries ?? []
  const favorite = (id: string) => entries.some((entry) => entry.styleId === id && entry.favorite)
  async function toggleFavorite(id: string) {
    if (working.current || !library.isSuccess) return
    working.current = true
    setBusy(true)
    setError('')
    try {
      await updateStyleLibrary(id, favorite(id) ? 'unfavorite' : 'favorite')
      await library.refetch({ throwOnError: true })
    } catch (e) {
      setError(e instanceof Error ? e.message : '收藏保存失败')
    } finally {
      working.current = false
      setBusy(false)
    }
  }
  const linked = useStore(editor.document, (s) =>
    s.edges
      .filter((e) => e.target === node.id)
      .find((e) => s.nodes.find((n) => n.id === e.source)?.data.imageStyle),
  )
  const current = useStore(editor.document, (s) =>
    s.nodes.find((n) => n.id === (node.type === 'text' ? node.id : linked?.source)),
  )
  const query = useQuery({
    queryKey: ['image-tool-styles'],
    queryFn: ({ signal }) => getImageStyles(signal),
    enabled: open,
  })
  const [error, setError] = useState('')
  async function select(style: Style) {
    if (!persistence || working.current || !writable) return
    working.current = true
    setBusy(true)
    setError('')
    try {
      await persistence.controller.beforeOperation()
      const value = { id: style.id, revision: style.revision }
      if (current) editor.commands.setImageStyle(current.id, value, style.name)
      else {
        const state = editor.read(),
          source: CanvasNode = {
            id: crypto.randomUUID(),
            type: 'text',
            name: style.name,
            schemaVersion: 1,
            position: { x: node.position.x - 480, y: node.position.y },
            data: { text: '', prompt: '', imageStyle: value },
          }
        const order =
          1 + Math.max(-1, ...state.edges.filter((e) => e.target === node.id).map((e) => e.order))
        editor.commands.insertGraph(
          {
            nodes: [source],
            edges: [{ id: crypto.randomUUID(), source: source.id, target: node.id, order }],
          },
          node.id,
        )
      }
      await persistence.controller.flush()
      try {
        await updateStyleLibrary(style.id, 'use')
        await library.refetch({ throwOnError: true })
      } catch {
        setDetail(undefined)
        setError('风格已应用，最近使用更新失败')
        return
      }
      setDetail(undefined)
      setOpen(false)
    } catch (e) {
      await persistence.controller.rejectExternalWrite(e)
      setError(e instanceof Error ? e.message : '风格连接失败')
    } finally {
      working.current = false
      setBusy(false)
    }
  }
  const [search, setSearch] = useState(''),
    [category, setCategory] = useState(''),
    [expanded, setExpanded] = useState(false)
  const styles = (query.data?.styles ?? []).filter(
    (style) =>
      (view === 'gallery' ||
        (view === 'favorites'
          ? favorite(style.id)
          : entries.some((entry) => entry.styleId === style.id && entry.lastUsedAt))) &&
      (!category || category === style.category) &&
      style.name.toLowerCase().includes(search.trim().toLowerCase()),
  )
  if (view === 'recent') {
    const rank = new Map(entries.map((entry, index) => [entry.styleId, index]))
    styles.sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0))
  }
  const categories = [
    ['', '推荐'],
    ['photography', '摄影'],
    ['illustration', '插画'],
    ['painting', '绘画'],
    ['3d', '3D'],
    ['design', '设计'],
  ]
  return (
    <Dialog.Root
      open={open && writable}
      onOpenChange={(next) => {
        if (working.current) return
        setOpen(next)
        if (!next) {
          setDetail(undefined)
          setView('gallery')
        }
      }}
    >
      <Dialog.Trigger asChild>
        <Button
          variant="ghost"
          size="sm"
          disabled={!writable}
          title="风格库"
          aria-label="参考风格"
          className="h-8 min-w-8 gap-1 rounded-control px-2"
        >
          <Palette className="size-3.5" />
          {current?.name}
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[130] bg-black/65" />
        <Dialog.Content
          aria-describedby={undefined}
          data-canvas-controls
          className={cn(
            'nodrag nopan nowheel fixed top-1/2 left-1/2 z-[131] flex -translate-1/2 flex-col overflow-hidden rounded-dialog border border-line bg-popover text-sm text-foreground shadow-panel',
            expanded
              ? 'h-[calc(100dvh-48px)] w-[min(1600px,calc(100vw-48px))]'
              : 'h-[70dvh] w-[min(810px,calc(100vw-24px))]',
          )}
        >
          <header className="flex flex-wrap items-center gap-3 px-5 pt-5 pb-3">
            <Dialog.Title className="sr-only">风格库</Dialog.Title>
            <Tabs value={view} variant="segment" onValueChange={setView}>
              <TabsList aria-label="风格库视图" className="bg-field">
                {[
                  ['gallery', '风格广场'],
                  ['favorites', '我的收藏'],
                  ['recent', '最近使用'],
                ].map(([id, name]) => (
                  <TabsTrigger key={id} value={id} disabled={busy} className="h-8 px-3">
                    {name}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
            <label className="mr-auto flex h-8 min-w-24 flex-1 items-center gap-2 rounded-control bg-field px-2">
              <Search className="size-3.5 shrink-0 text-soft" />
              <Input
                aria-label="搜索风格"
                placeholder="搜索风格"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-8 min-w-0 border-0 bg-transparent px-0"
              />
            </label>
            <Button
              size="icon"
              variant="ghost"
              aria-label={expanded ? '缩小风格库' : '放大风格库'}
              onClick={() => setExpanded(!expanded)}
            >
              {expanded ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
            </Button>
            <Dialog.Close asChild>
              <Button size="icon" variant="ghost" aria-label="关闭风格库">
                <X className="size-3.5" />
              </Button>
            </Dialog.Close>
          </header>
          <div className="flex flex-wrap items-center gap-1 border-b border-line px-5 py-2">
            {categories.map(([id, name]) => (
              <Button
                variant="ghost"
                size="sm"
                key={id}
                aria-pressed={category === id}
                className="rounded-control px-3 aria-pressed:bg-surface-hover"
                onClick={() => setCategory(id)}
              >
                {name}
              </Button>
            ))}
            {linked && (
              <Button
                variant="ghost"
                size="icon"
                className="ml-auto"
                aria-label="断开风格引用"
                title="断开风格引用"
                onClick={() => {
                  editor.commands.removeEdges([linked.id])
                  setOpen(false)
                }}
              >
                <Unlink className="size-3.5" />
              </Button>
            )}
          </div>
          {query.isError && <Button onClick={() => void query.refetch()}>读取失败，重试</Button>}
          {library.isError && (
            <Button onClick={() => void library.refetch()}>风格库读取失败，重试</Button>
          )}
          {error && <FormError>{error}</FormError>}
          <div
            className={cn(
              'grid flex-1 auto-rows-max grid-cols-2 gap-4 overflow-y-auto overscroll-contain px-5 pt-4 pb-6 sm:grid-cols-4',
              expanded && 'lg:grid-cols-8',
            )}
          >
            {styles.map((style) => (
              <div key={style.id} className="group relative flex min-w-0 flex-col gap-1.5">
                <button
                  type="button"
                  aria-label={style.name}
                  disabled={!writable || busy}
                  aria-pressed={current?.data.imageStyle?.id === style.id}
                  title="双击使用风格"
                  className="relative block aspect-[3/4] w-full cursor-pointer overflow-hidden rounded-content border border-transparent bg-field aria-pressed:border-selection"
                  onDoubleClick={() => void select(style)}
                  onClick={(e) => {
                    if (e.detail === 0) setDetail(style)
                  }}
                >
                  <img
                    src={style.previewUrl}
                    alt=""
                    loading="lazy"
                    className="size-full object-cover"
                  />
                  {current?.data.imageStyle?.id === style.id && (
                    <Check className="absolute bottom-2 left-2 size-3.5" />
                  )}
                </button>
                <Button
                  variant="secondary"
                  size="icon"
                  disabled={busy || !library.isSuccess}
                  aria-label={(favorite(style.id) ? '取消收藏' : '收藏') + style.name}
                  aria-pressed={favorite(style.id)}
                  onClick={() => void toggleFavorite(style.id)}
                  className="absolute top-2 right-2 size-8 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 aria-pressed:opacity-100 [@media(hover:none)]:opacity-100"
                >
                  <Star className={cn('size-3.5', favorite(style.id) && 'fill-current')} />
                </Button>
                <Button
                  size="icon"
                  variant="secondary"
                  aria-label={'预览' + style.name}
                  className="absolute right-2 bottom-8 size-8 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
                  onClick={() => setDetail(style)}
                >
                  <Maximize2 className="size-3.5" />
                </Button>
                <span className="truncate px-0.5 font-medium">{style.name}</span>
              </div>
            ))}
          </div>
          <Dialog.Root
            open={!!detail}
            onOpenChange={(next) => {
              if (!next) setDetail(undefined)
            }}
          >
            <Dialog.Portal>
              <Dialog.Overlay className="fixed inset-0 z-[132] bg-black/65" />
              {detail && (
                <Dialog.Content
                  aria-describedby={undefined}
                  data-canvas-controls
                  className="fixed top-1/2 left-1/2 z-[133] grid max-h-[90dvh] w-[min(680px,calc(100vw-32px))] -translate-1/2 overflow-y-auto rounded-dialog border border-line bg-popover text-sm text-foreground shadow-panel"
                >
                  <div className="flex items-center justify-between gap-3 px-4 py-2">
                    <Dialog.Title>{detail.name}</Dialog.Title>
                    <Dialog.Close asChild>
                      <Button variant="ghost" size="icon" aria-label="关闭风格预览">
                        <X className="size-3.5" />
                      </Button>
                    </Dialog.Close>
                  </div>
                  <img
                    src={detail.previewUrl}
                    alt={detail.name}
                    className="max-h-[65dvh] w-full object-contain"
                  />
                  <div className="flex items-center justify-between gap-3 p-4">
                    <span className="text-soft">{detail.sourceName}</span>
                    <Button size="sm" disabled={busy} onClick={() => void select(detail)}>
                      使用
                    </Button>
                  </div>
                </Dialog.Content>
              )}
            </Dialog.Portal>
          </Dialog.Root>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
