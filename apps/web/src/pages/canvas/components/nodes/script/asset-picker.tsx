import { CanvasPreviewImage } from '@/pages/canvas/components/canvas-preview-image'
import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Upload, X, Trash2 } from 'lucide-react'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { useScriptImageBinding } from '@/pages/canvas/hooks/use-script-image-binding'
import { listImageTasks } from '@/services/api/image-generation'
import { uploadAgentImage } from '@/services/api/image-assets'
import {
  isScriptImage,
  scriptImageFingerprint,
  scriptImageMedia,
} from '@/pages/canvas/editor/script/image-binding'
import type { ImageAsset } from '@opengencanvas/client/types/image-generation'
export function ScriptAssetPicker({
  nodeId,
  assetId,
  shotId,
  onClose,
}: {
  nodeId: string
  assetId?: string
  shotId?: string
  onClose: () => void
}) {
  const target = { assetId, shotId }
  const { source, nodes, writable, resolve, bind, reset } = useScriptImageBinding(nodeId, target)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null),
    abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])
  const history = useQuery({
    queryKey: ['script-image-library'],
    queryFn: () => listImageTasks(),
    retry: false,
  })
  const images = new Map<string, ImageAsset>()
  for (const node of nodes)
    if (
      node.type === 'image' &&
      node.data.result &&
      isScriptImage(node.data.result) &&
      !node.data.layerComposition
    )
      images.set(node.data.result.id, node.data.result)
  for (const task of history.data?.tasks ?? [])
    if (task.kind !== 'video' && task.kind !== 'audio') {
      if (task.result && isScriptImage(task.result)) images.set(task.result.id, task.result)
      for (const output of task.outputs ?? [])
        if (isScriptImage(output.asset)) images.set(output.asset.id, output.asset)
    }
  const shot = source?.data.script?.shots.find((item) => item.id === shotId)
  const overridden = !!(assetId && shot && Object.hasOwn(shot.characterImages ?? {}, assetId))
  const targetExists =
    !!source?.data.script &&
    (assetId
      ? source.data.script.assets.some(
          (a) =>
            a.id === assetId &&
            (!shotId || (a.kind === 'character' && shot?.assetIds.includes(a.id))),
        )
      : !!shot)
  const currentImage =
    source?.data.script && targetExists
      ? scriptImageMedia(source.data.script, target, nodes, source.data.scriptAssets)
      : undefined
  const choose = async (image?: ImageAsset) => {
    if (busy || !writable) return
    setBusy(true)
    setError('')
    try {
      await bind(image)
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : '绑定失败')
    } finally {
      setBusy(false)
    }
  }
  const applySharedImage = async () => {
    if (busy || !writable) return
    setBusy(true)
    setError('')
    try {
      await reset()
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : '恢复共享图失败')
    } finally {
      setBusy(false)
    }
  }
  const upload = async (file?: File) => {
    if (!file || busy || !writable) return
    setBusy(true)
    setError('')
    abort.current = new AbortController()
    try {
      const { doc } = resolve(),
        expected = scriptImageFingerprint(doc, target)
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type))
        throw new Error('请选择 PNG、JPEG 或 WebP 图片')
      if (file.size > 30 * 1024 * 1024) throw new Error('图片不能超过 30 MiB')
      const image = await uploadAgentImage(crypto.randomUUID(), file, abort.current.signal)
      await bind(image, expected)
      onClose()
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError'))
        setError(e instanceof Error ? e.message : '上传失败，原绑定已保留')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog.Root open onOpenChange={(open) => !open && !busy && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[160] bg-black/70" />
        <Dialog.Content
          aria-describedby={undefined}
          data-canvas-controls
          className="fixed top-1/2 left-1/2 z-[161] flex max-h-[calc(100dvh-32px)] w-[min(800px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 flex-col rounded-[var(--radius-dialog)] border border-border bg-popover p-4 text-sm"
        >
          <header className="mb-3 flex items-center gap-2">
            <Dialog.Title className="mr-auto font-medium">选择参考图</Dialog.Title>
            {overridden && (
              <Button
                size="sm"
                variant="ghost"
                disabled={busy || !writable}
                onClick={() => void applySharedImage()}
              >
                使用共享图
              </Button>
            )}
            <Button
              size="sm"
              variant="secondary"
              disabled={busy || !writable}
              onClick={() => input.current?.click()}
            >
              <Upload className="size-3.5" />
              {busy ? '处理中…' : '本地上传'}
            </Button>
            <IconButton
              aria-label="移除参考图"
              disabled={busy || !writable || !currentImage}
              onClick={() => void choose()}
            >
              <Trash2 />
            </IconButton>
            <IconButton aria-label="关闭图片库" disabled={busy} onClick={onClose}>
              <X />
            </IconButton>
          </header>
          <input
            ref={input}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            aria-label="上传参考图"
            onChange={(e) => {
              void upload(e.currentTarget.files?.[0])
              e.currentTarget.value = ''
            }}
          />
          {error && <Alert className="mb-3">{error}</Alert>}
          <div className="grid min-h-32 grid-cols-3 gap-2 overflow-auto sm:grid-cols-5">
            {[...images.values()].map((image) => (
              <button
                key={image.id}
                type="button"
                disabled={busy || !writable || currentImage?.id === image.id}
                aria-pressed={currentImage?.id === image.id}
                onClick={() => void choose(image)}
                aria-label={`绑定图片 ${image.id}`}
                className="aspect-square min-h-8 overflow-hidden rounded-lg border border-line hover:border-contrast/60 focus-visible:outline focus-visible:outline-contrast/60 disabled:opacity-50 aria-pressed:border-white"
              >
                <CanvasPreviewImage
                  asset={image}
                  alt="历史图片"
                  className="size-full object-cover"
                />
              </button>
            ))}
          </div>
          {history.isError && (
            <div className="mt-3 flex items-center gap-2 text-muted-foreground">
              <span>历史图片读取失败，画布图片仍可使用</span>
              <Button size="sm" variant="ghost" onClick={() => void history.refetch()}>
                重试
              </Button>
            </div>
          )}
          {!images.size && !history.isPending && (
            <p className="py-6 text-center text-muted-foreground">暂无可用图片，可以本地上传</p>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
