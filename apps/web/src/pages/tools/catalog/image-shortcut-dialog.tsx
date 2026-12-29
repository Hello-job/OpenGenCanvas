import { sessionFetch } from '@opengencanvas/client/services/api/session-fetch'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { SmartEditEntry } from '@/pages/tools/smart-edit/smart-edit-entry'
import { VideoReverseDialog } from '@/pages/tools/video-reverse/video-reverse-dialog'
import { UpscaleVideoDialog } from '@/pages/tools/smart-upscale/upscale-video-dialog'
import type { VideoAsset } from '@/types/video-tool'
import { ShortcutResults } from './shortcut-results'
import { ShortcutExample } from './shortcut-example'
import { useEffect, useRef, useState } from 'react'
import { useBlocker, useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { FolderOpen, Upload, X } from 'lucide-react'
import type { CatalogGroup, ImageShortcut } from '@opengencanvas/client/lib/tool-catalog'
import type { ImageAsset } from '@opengencanvas/client/types/image-generation'
import { listScopes } from '@opengencanvas/client/services/api/teams'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { cn } from '@opengencanvas/ui/lib/utils'
import { useAnimatedSidebar } from '@/components/ui/beui/animated-sidebar'
import { ImageLibraryDialog } from '@/components/platform/image-library-dialog'
import { uploadImageToolReference } from '@/lib/image-tool/services/image-tool'
import { prepareImageToolCanvas, prepareVideoReverseCanvas } from '@/services/api/image-tool-canvas'
import { useToolMedia } from '@/lib/media/hooks/use-tool-media'

type Source =
  | { kind: 'file'; file: File; url: string }
  | { kind: 'example'; url: string }
  | { kind: 'asset'; asset: ImageAsset; url: string }

export function ImageShortcutDialog({
  tool,
  category,
  result,
  scopeId,
  userId,
  reverseJob,
  onClose,
}: {
  tool: ImageShortcut
  category?: CatalogGroup
  result?: { canvasId: string; nodeId: string }
  scopeId: string
  userId: string
  reverseJob?: string
  onClose: () => void
}) {
  const navigate = useNavigate()
  const media = useToolMedia()
  const sidebar = useAnimatedSidebar()
  const navigating = useRef(false)
  const trigger = useRef<HTMLElement | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const [video, setVideo] = useState<VideoAsset>()
  const [uploadBusy, setUploadBusy] = useState(false)
  const [library, setLibrary] = useState(false)
  const [drag, setDrag] = useState(false)
  const [source, setSource] = useState<Source>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const held = useRef(false)
  const attempt = useRef<{ requestId: string; launch?: ReturnType<typeof prepareImageToolCanvas> }>(
    { requestId: crypto.randomUUID() },
  )
  useBlocker({
    shouldBlockFn: () => (held.current || uploadBusy) && !navigating.current,
    enableBeforeUnload: () => held.current || uploadBusy,
  })
  const scopes = useQuery({
    queryKey: ['teams', userId, 'scopes'],
    queryFn: ({ signal }) => listScopes(signal),
    retry: false,
  })
  const scope = scopes.data?.scopes.find((s) => s.id === scopeId)
  const writable = !scopes.isError && !!scope?.permissions.write && scope.resourcesAvailable
  const unavailable =
    scopes.error?.message || (scopes.isSuccess && !writable ? '当前空间无法创建编辑画布' : '')
  useEffect(
    () => () => {
      if (source?.kind === 'file') URL.revokeObjectURL(source.url)
    },
    [source],
  )
  function choose(value: Source) {
    if (held.current) return
    attempt.current = { requestId: crypto.randomUUID() }
    setError('')
    setVideo(undefined)
    setSource(value)
    void edit(value)
  }
  function selectFile(file?: File) {
    if (!file || !writable || held.current) return
    if (
      file.size > 30 * 1024 * 1024 ||
      !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)
    ) {
      setError('请上传 30 MB 以内的 PNG、JPEG 或 WebP 图片')
      return
    }
    choose({ kind: 'file', file, url: URL.createObjectURL(file) })
  }
  async function edit(selected: Source) {
    if (held.current || !writable || scopes.isError) return
    held.current = true
    setBusy(true)
    setError('')
    try {
      const work = attempt.current
      if (!work.launch) {
        let asset: ImageAsset
        if (selected.kind === 'asset') asset = selected.asset
        else {
          let file: File
          if (selected.kind === 'file') file = selected.file
          else {
            const response = await sessionFetch(selected.url)
            if (!response.ok) throw new Error('示例图片读取失败')
            const blob = await response.blob()
            file = new File([blob], tool.id + '.webp', { type: blob.type })
          }
          asset = await uploadImageToolReference({ scopeId, requestId: work.requestId }, file)
        }
        work.launch = prepareImageToolCanvas(scopeId, tool.name, asset)
      }
      const { canvasId, nodeId } = await work.launch()
      navigating.current = true
      await navigate({
        to: '/canvas/$canvasId',
        params: { canvasId },
        search: { edit: tool.id, fromTool: tool.id, category, node: nodeId },
      })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '图片工具打开失败')
    } finally {
      navigating.current = false
      held.current = false
      setBusy(false)
    }
  }
  async function openVideo(asset: VideoAsset) {
    if (held.current || !writable) return
    held.current = true
    setBusy(true)
    setError('')
    setVideo(asset)
    setSource(undefined)
    try {
      const work = attempt.current
      work.launch ??= prepareVideoReverseCanvas(scopeId, asset)
      const { canvasId, nodeId } = await work.launch()
      navigating.current = true
      await navigate({
        to: '/canvas/$canvasId',
        params: { canvasId },
        search: { fromTool: 'reverse', ask: 'video-reverse', node: nodeId, category },
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : '视频画布打开失败')
    } finally {
      navigating.current = false
      held.current = false
      setBusy(false)
    }
  }
  if ((tool.id === 'enhance' || tool.id === 'reverse') && !result) {
    if (tool.id === 'reverse' && reverseJob) {
      return (
        <VideoReverseDialog
          job={reverseJob}
          scopeId={scopeId}
          userId={userId}
          readable={!!scope?.permissions.read && !scopes.isError}
          accessError={
            scopes.error?.message ||
            (scopes.isSuccess && !scope?.permissions.read ? '无权访问此空间' : '')
          }
          writable={writable}
          onClose={onClose}
        />
      )
    }
    if (video && tool.id === 'enhance')
      return (
        <UpscaleVideoDialog
          key={video.id}
          source={video}
          userId={userId}
          scopeId={scopeId}
          writable={writable}
          onReplace={() => setVideo(undefined)}
        />
      )
    return (
      <SmartEditEntry
        userId={userId}
        scopeId={scopeId}
        writable={writable && !busy}
        title={tool.name}
        mixed
        onBusy={setUploadBusy}
        onClose={() => {
          if (!held.current) onClose()
        }}
        combinedLibrary
        uploadLabel="上传图片或视频"
        preview={
          <div className="group relative aspect-video w-[360px] max-w-full overflow-hidden rounded-2xl bg-card">
            <img
              src={media(`example.shortcut.${tool.id}.preview`, tool.cover)}
              alt={tool.name + '效果示例'}
              className="size-full object-cover"
            />
            {tool.id !== 'reverse' && (
              <Button
                variant="ghost"
                size="sm"
                aria-label="使用示例图片"
                disabled={busy || uploadBusy || !writable}
                className="absolute right-2 bottom-2 bg-black/65 px-2 text-white opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
                onClick={() =>
                  choose({
                    kind: 'example',
                    url: media(`example.shortcut.${tool.id}.source`, tool.example),
                  })
                }
              >
                使用示例
              </Button>
            )}
          </div>
        }
        onPick={(picked) => {
          if (picked.kind === 'video' && tool.id === 'reverse') {
            attempt.current = { requestId: crypto.randomUUID() }
            void openVideo(picked.asset)
          } else if (picked.kind === 'video') setVideo(picked.asset)
          else choose({ kind: 'asset', asset: picked.asset, url: picked.asset.url })
        }}
        error={error || unavailable}
        onRetryScope={
          scopes.isError
            ? () => void scopes.refetch()
            : error && video && tool.id === 'reverse'
              ? () => void openVideo(video)
              : error && source
                ? () => void edit(source)
                : undefined
        }
      />
    )
  }
  const inset = sidebar.open ? 'md:left-60' : 'md:left-16'
  return (
    <Dialog.Root
      open
      onOpenChange={(next) => {
        if (!next && !held.current) onClose()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay
          className={cn('fixed inset-0 z-40 bg-workspace/85 backdrop-blur-xl', inset)}
        />
        <Dialog.Content
          aria-describedby={undefined}
          onOpenAutoFocus={() => {
            trigger.current =
              document.activeElement instanceof HTMLAnchorElement ? document.activeElement : null
          }}
          onCloseAutoFocus={(event) => {
            const target = trigger.current?.isConnected
              ? trigger.current
              : document.querySelector<HTMLElement>(`[data-image-shortcut="${tool.id}"]`)
            if (target) {
              event.preventDefault()
              target.focus({ preventScroll: true })
            }
          }}
          className={cn(
            'fixed inset-0 z-50 flex flex-col overflow-y-auto px-4 py-12 text-sm text-foreground outline-none',
            inset,
          )}
        >
          <Dialog.Close asChild>
            <IconButton
              aria-label="关闭快捷工具"
              disabled={busy}
              className="absolute top-4 right-4 bg-accent"
            >
              <X />
            </IconButton>
          </Dialog.Close>
          <div className="mx-auto my-auto flex w-full max-w-[600px] flex-col items-center gap-6">
            {result ? (
              <ShortcutResults
                tool={tool}
                scopeId={scopeId}
                userId={userId}
                category={category}
                {...result}
                onNew={() =>
                  void navigate({
                    to: '/ai-tools',
                    search: { tool: tool.id, category, scopeId },
                    replace: true,
                  })
                }
              />
            ) : (
              <>
                <ShortcutExample
                  tool={tool}
                  disabled={busy || !writable}
                  choose={(url) => choose({ kind: 'example', url })}
                />
                <Dialog.Title className="font-semibold">{tool.name}</Dialog.Title>
                <div
                  onDragOver={(e) => {
                    if (e.dataTransfer.types.includes('Files')) {
                      e.preventDefault()
                      setDrag(true)
                    }
                  }}
                  onDragLeave={() => setDrag(false)}
                  onDrop={(e) => {
                    e.preventDefault()
                    setDrag(false)
                    if (e.dataTransfer.files.length === 1) selectFile(e.dataTransfer.files[0])
                    else setError('请选择一张图片')
                  }}
                  className={cn(
                    'flex min-h-[245px] w-full flex-col items-center justify-center gap-5 rounded-3xl bg-card p-5',
                    drag && 'ring-1 ring-primary',
                  )}
                >
                  {source ? (
                    <div className="relative">
                      <img
                        src={source.url}
                        alt="待编辑原图"
                        className="max-h-40 max-w-full rounded-2xl object-contain"
                      />
                      <IconButton
                        aria-label="移除原图"
                        disabled={busy}
                        onClick={() => {
                          setSource(undefined)
                          setError('')
                        }}
                        className="absolute top-1 right-1 bg-black/70 text-white"
                      >
                        <X />
                      </IconButton>
                    </div>
                  ) : (
                    <Upload className="size-3.5 text-muted-foreground" aria-hidden />
                  )}
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button
                      variant="secondary"
                      className="h-9 border-0 bg-accent"
                      disabled={busy || !writable}
                      onClick={() => input.current?.click()}
                    >
                      <Upload className="size-3.5" />
                      从本地上传
                    </Button>
                    <Button
                      variant="secondary"
                      className="h-9 border-0 bg-accent"
                      disabled={busy || !writable}
                      onClick={() => setLibrary(true)}
                    >
                      <FolderOpen className="size-3.5" />
                      从资产库选择
                    </Button>
                    {source && error && (
                      <Button
                        className="h-9 rounded-lg"
                        disabled={busy || !writable}
                        onClick={() => void edit(source)}
                      >
                        重试打开
                      </Button>
                    )}
                  </div>
                  {busy && (
                    <span role="status" className="text-soft">
                      正在打开…
                    </span>
                  )}
                  {(error || unavailable) && <FormError>{error || unavailable}</FormError>}
                  {scopes.isError && (
                    <Button variant="ghost" onClick={() => void scopes.refetch()}>
                      重新读取
                    </Button>
                  )}
                </div>
                <input
                  ref={input}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  aria-label="上传待编辑原图"
                  onChange={(e) => {
                    selectFile(e.target.files?.[0])
                    e.target.value = ''
                  }}
                />
              </>
            )}
          </div>
          <ImageLibraryDialog
            userId={userId}
            scopeId={scopeId}
            open={library}
            onOpenChange={setLibrary}
            disabled={busy || !writable}
            onPick={(asset) => choose({ kind: 'asset', asset, url: asset.url })}
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
