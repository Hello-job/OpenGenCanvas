import { sessionFetch } from '@opengencanvas/client/services/api/session-fetch'
import { useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, FolderOpen, Upload, X } from 'lucide-react'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { cn } from '@opengencanvas/ui/lib/utils'
import { useAnimatedSidebar } from '@/components/ui/beui/animated-sidebar'
import { VisualAssetLibraryDialog } from '@/components/platform/visual-asset-library-dialog'
import { ImageLibraryDialog } from '@/components/platform/image-library-dialog'
import { VideoLibraryDialog } from '@/components/media/references/video-reference'
import { uploadImageToolReference } from '@/lib/image-tool/services/image-tool'
import { uploadVideoReference } from '@/lib/video-tool/services/video-tool'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu'
import type { EditSource } from './smart-edit-page'
import { smartEditExamples } from '@opengencanvas/client/lib/tool-media'
import { useToolMedia } from '@/lib/media/hooks/use-tool-media'

export function SmartEditEntry({
  userId,
  scopeId,
  writable,
  title,
  mixed,
  onBusy,
  onPick,
  onClose,
  error,
  onRetryScope,
  preview,
  uploadLabel,
  combinedLibrary = false,
}: {
  userId: string
  scopeId: string
  writable: boolean
  title: string
  mixed: boolean
  onBusy: (value: boolean) => void
  onPick: (source: EditSource) => void
  onClose: () => void
  error: string
  preview?: ReactNode
  combinedLibrary?: boolean
  uploadLabel?: string
  onRetryScope?: () => void
}) {
  const { open } = useAnimatedSidebar()
  const media = useToolMedia()
  const inset = open ? 'md:left-60' : 'md:left-16'
  const [index, setIndex] = useState(mixed ? 2 : 0)
  const example = smartEditExamples[index]
  const suffix = example.kind === 'video' ? '.video' : ''
  const ex = { ...example, url: media(`example.smart-edit.${example.id}${suffix}`, example.url) }
  const count = mixed ? smartEditExamples.length : 2
  const [library, setLibrary] = useState<'image' | 'video'>()
  const [busy, setBusy] = useState(false)
  const [drag, setDrag] = useState(false)
  const [failure, setFailure] = useState('')
  const [retrySource, setRetrySource] = useState<File | typeof ex>()
  const lock = useRef(false)
  const input = useRef<HTMLInputElement>(null)
  const attempt = useRef<{ source: File | string; id: string } | undefined>(undefined)
  const locked = busy || !writable
  async function select(source: File | typeof ex) {
    if (lock.current || !writable) return
    lock.current = true
    setBusy(true)
    onBusy(true)
    setFailure('')
    setRetrySource(undefined)
    try {
      const key = source instanceof File ? source : source.url
      if (attempt.current?.source !== key)
        attempt.current = { source: key, id: crypto.randomUUID() }
      const id = attempt.current.id
      let file: File
      if (source instanceof File) file = source
      else {
        const r = await sessionFetch(source.url)
        if (!r.ok) throw new Error('示例素材读取失败')
        const blob = await r.blob()
        const format = blob.type === 'image/jpeg' ? 'jpg' : blob.type.split('/')[1]
        file = new File([blob], `${source.id}.${format}`, { type: blob.type })
      }
      if (mixed && (file.type === 'video/mp4' || /\.mp4$/i.test(file.name))) {
        onPick({ kind: 'video', asset: await uploadVideoReference(scopeId, id, file) })
      } else {
        if (
          !file.size ||
          file.size > 30 * 1024 * 1024 ||
          !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)
        )
          throw new Error(
            mixed
              ? '请选择 30 MB 以内的图片或 64 MB 以内的 MP4'
              : '请选择 30 MB 以内的 PNG、JPEG 或 WebP 图片',
          )
        onPick({
          kind: 'image',
          asset: await uploadImageToolReference({ scopeId, requestId: id }, file),
        })
      }
    } catch (cause) {
      setRetrySource(source)
      setFailure(cause instanceof Error ? cause.message : '素材读取失败')
    } finally {
      lock.current = false
      setBusy(false)
      onBusy(false)
    }
  }
  return (
    <Dialog.Root
      open
      onOpenChange={(v) => {
        if (!v && !lock.current) onClose()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay
          className={cn('fixed inset-0 z-40 bg-workspace/85 backdrop-blur-xl', inset)}
        />
        <Dialog.Content
          aria-describedby={undefined}
          className={cn(
            'fixed inset-0 z-50 flex flex-col overflow-y-auto px-4 py-12 outline-none',
            inset,
          )}
        >
          <Dialog.Close asChild>
            <IconButton
              aria-label={combinedLibrary ? '关闭' + title : '关闭编辑工具'}
              disabled={busy}
              className="absolute top-4 right-4 bg-accent"
            >
              <X />
            </IconButton>
          </Dialog.Close>
          <div className="mx-auto my-auto flex w-full max-w-[600px] flex-col items-center gap-5">
            {preview ?? (
              <div className="group relative aspect-video w-[360px] max-w-full overflow-hidden rounded-2xl bg-card">
                {ex.kind === 'video' ? (
                  <video
                    aria-label={ex.name}
                    src={ex.url}
                    autoPlay={false}
                    muted
                    playsInline
                    controls
                    className="size-full object-cover"
                  />
                ) : (
                  <img src={ex.url} alt={ex.name} className="size-full object-cover" />
                )}
                <div className="absolute inset-x-2 top-2 flex justify-between gap-1">
                  <IconButton
                    aria-label="上一个示例"
                    className="bg-black/60 text-white"
                    onClick={() => setIndex((index + count - 1) % count)}
                  >
                    <ChevronLeft />
                  </IconButton>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="ml-auto bg-black/60 text-white"
                    disabled={locked}
                    onClick={() => void select(ex)}
                  >
                    使用示例
                  </Button>
                  <IconButton
                    aria-label="下一个示例"
                    className="bg-black/60 text-white"
                    onClick={() => setIndex((index + 1) % count)}
                  >
                    <ChevronRight />
                  </IconButton>
                </div>
              </div>
            )}
            <Dialog.Title className="font-semibold">{title}</Dialog.Title>
            <div
              className={cn(
                'grid min-h-[245px] w-full content-center justify-items-center gap-4 rounded-3xl bg-card p-5',
                drag && 'ring-1 ring-primary',
              )}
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
                if (e.dataTransfer.files.length === 1) void select(e.dataTransfer.files[0])
                else setFailure('请选择一份素材')
              }}
            >
              {preview && <span className="text-muted-foreground">将文件拖至此处添加</span>}
              <div className="flex flex-wrap justify-center gap-2">
                <Button
                  variant="secondary"
                  className={combinedLibrary ? 'h-9' : undefined}
                  disabled={locked}
                  onClick={() => input.current?.click()}
                >
                  <Upload />
                  {busy ? '读取中…' : '从本地上传'}
                </Button>
                {mixed && combinedLibrary ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    className="h-9"
                    disabled={locked}
                    onClick={() => setLibrary('image')}
                  >
                    <FolderOpen />
                    从资产库选择
                  </Button>
                ) : mixed ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="secondary" disabled={locked}>
                        <FolderOpen />
                        从资产库选择
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent>
                      <DropdownMenuItem onSelect={() => setLibrary('image')}>图片</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => setLibrary('video')}>视频</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : (
                  <Button variant="secondary" disabled={locked} onClick={() => setLibrary('image')}>
                    <FolderOpen />
                    从资产库选择
                  </Button>
                )}
              </div>
              <FormError>{failure || error}</FormError>
              {onRetryScope && (
                <Button variant="ghost" onClick={onRetryScope}>
                  重新读取
                </Button>
              )}
              {failure && retrySource && (
                <Button variant="ghost" disabled={locked} onClick={() => void select(retrySource)}>
                  重试
                </Button>
              )}
            </div>
            <input
              hidden
              ref={input}
              type="file"
              aria-label={uploadLabel ?? '上传编辑素材'}
              accept={'image/png,image/jpeg,image/webp' + (mixed ? ',video/mp4' : '')}
              onChange={(e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) void select(f)
              }}
            />
          </div>
          {combinedLibrary && mixed ? (
            <VisualAssetLibraryDialog
              mixed
              confirmSelection
              open={!!library}
              onOpenChange={(v) => {
                if (!v) setLibrary(undefined)
              }}
              userId={userId}
              scopeId={scopeId}
              disabled={locked}
              onPick={onPick}
            />
          ) : (
            <ImageLibraryDialog
              open={library === 'image'}
              onOpenChange={(v) => {
                if (!v) setLibrary(undefined)
              }}
              userId={userId}
              scopeId={scopeId}
              disabled={locked}
              onPick={(asset) => onPick({ kind: 'image', asset })}
            />
          )}
          {mixed && !combinedLibrary && (
            <VideoLibraryDialog
              open={library === 'video'}
              onOpenChange={(v) => {
                if (!v) setLibrary(undefined)
              }}
              userId={userId}
              scopeId={scopeId}
              disabled={locked}
              onPick={(asset) => onPick({ kind: 'video', asset })}
            />
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
