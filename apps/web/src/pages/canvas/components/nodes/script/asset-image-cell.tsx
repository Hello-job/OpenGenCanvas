import { CanvasPreviewImage } from '@/pages/canvas/components/canvas-preview-image'
import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { useRef, useState } from 'react'
import { Image, Replace, Trash2, X, RotateCcw } from 'lucide-react'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { useScriptImageBinding } from '@/pages/canvas/hooks/use-script-image-binding'
import {
  scriptImageDragType,
  readScriptImageDrag,
  scriptImageFingerprint,
  scriptImageMedia,
} from '@/pages/canvas/editor/script/image-binding'
import { cn } from '@opengencanvas/ui/lib/utils'
import { ScriptAssetPicker } from './asset-picker'

export function ScriptAssetImageCell({
  nodeId,
  assetId,
  shotId,
  label,
  disabled = false,
  className,
}: {
  nodeId: string
  assetId?: string
  shotId?: string
  label: string
  disabled?: boolean
  className?: string
}) {
  const target = { assetId, shotId },
    binding = useScriptImageBinding(nodeId, target)
  const [picker, setPicker] = useState(false),
    [preview, setPreview] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [over, setOver] = useState(false)
  const dragTarget = useRef<string | null>(null)
  const doc = binding.source?.data.script,
    shot = doc?.shots.find((item) => item.id === shotId),
    exists =
      !!doc &&
      (assetId
        ? doc.assets.some(
            (a) =>
              a.id === assetId &&
              (!shotId || (a.kind === 'character' && shot?.assetIds.includes(a.id))),
          )
        : !!shot),
    overridden = !!(assetId && shot && Object.hasOwn(shot.characterImages ?? {}, assetId)),
    image =
      doc && exists
        ? scriptImageMedia(doc, target, binding.nodes, binding.source?.data.scriptAssets)
        : undefined,
    locked = disabled || !binding.writable || !exists || busy
  const fail = (e: unknown) => setError(e instanceof Error ? e.message : '图片操作失败')
  const clear = async () => {
    if (locked) return
    setBusy(true)
    setError('')
    try {
      await binding.bind(undefined)
      setPreview(false)
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }
  const reset = async () => {
    if (locked) return
    setBusy(true)
    setError('')
    try {
      await binding.reset()
      setPreview(false)
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className={cn('group relative min-w-0', className)}>
      <button
        type="button"
        aria-label={label}
        disabled={!exists}
        draggable={!!image && !locked}
        onDragStart={(e) => {
          if (!image || locked) return e.preventDefault()
          e.stopPropagation()
          e.dataTransfer.effectAllowed = 'copy'
          e.dataTransfer.setData(
            scriptImageDragType,
            JSON.stringify({
              nodeId,
              assetId,
              shotId,
              mediaId: image.id,
            }),
          )
        }}
        onDragEnter={(e) => {
          if (locked || !e.dataTransfer.types.includes(scriptImageDragType)) return
          e.stopPropagation()
          e.preventDefault()
          try {
            dragTarget.current = scriptImageFingerprint(binding.resolve().doc, target)
            setOver(true)
          } catch (e) {
            fail(e)
          }
        }}
        onDragOver={(e) => {
          if (locked || !e.dataTransfer.types.includes(scriptImageDragType)) return
          e.stopPropagation()
          e.preventDefault()
          e.dataTransfer.dropEffect = 'copy'
        }}
        onDragLeave={() => setOver(false)}
        onDrop={async (e) => {
          if (locked || !e.dataTransfer.types.includes(scriptImageDragType)) return
          e.preventDefault()
          e.stopPropagation()
          setOver(false)
          setBusy(true)
          setError('')
          try {
            const payload = readScriptImageDrag(e.dataTransfer.getData(scriptImageDragType))
            if (!payload) throw new Error('无效的图片引用')
            const state = binding.resolve().state,
              source = state.nodes.find((n) => n.id === payload.nodeId)
            if (!source?.data.script) throw new Error('来源脚本已删除')
            const copied = scriptImageMedia(
              source.data.script,
              payload,
              state.nodes,
              source.data.scriptAssets,
            )
            if (!copied || copied.id !== payload.mediaId)
              throw new Error('来源图片已经更新，请重新拖拽')
            await binding.bind(copied, dragTarget.current ?? undefined)
          } catch (e) {
            fail(e)
          } finally {
            dragTarget.current = null
            setBusy(false)
          }
        }}
        onClick={() => {
          if (image) setPreview(true)
          else if (!locked) setPicker(true)
        }}
        className={cn(
          'flex min-h-24 w-full items-center justify-center overflow-hidden rounded border border-transparent bg-surface-dim hover:bg-contrast/5 focus-visible:outline focus-visible:outline-contrast/40 disabled:opacity-40',
          over && 'border-contrast/70',
        )}
      >
        {image ? (
          <CanvasPreviewImage
            asset={image}
            alt={label}
            draggable={false}
            className="max-h-32 max-w-full object-contain"
          />
        ) : (
          <Image className="size-3.5 text-muted-foreground" />
        )}
      </button>
      {(image || overridden) && !locked && (
        <div className="absolute right-0 bottom-0 flex rounded bg-panel/90 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">
          <IconButton aria-label={`更换${label}`} onClick={() => setPicker(true)}>
            <Replace />
          </IconButton>
          {image && (
            <IconButton aria-label={`移除${label}`} onClick={() => void clear()}>
              <Trash2 />
            </IconButton>
          )}
          {overridden && (
            <IconButton aria-label={`${label}使用共享图`} onClick={() => void reset()}>
              <RotateCcw />
            </IconButton>
          )}
        </div>
      )}
      {error && <Alert className="mt-1">{error}</Alert>}
      {picker && (
        <ScriptAssetPicker
          nodeId={nodeId}
          assetId={assetId}
          shotId={shotId}
          onClose={() => setPicker(false)}
        />
      )}
      {preview && image && (
        <Dialog.Root open onOpenChange={(open) => !open && !busy && setPreview(false)}>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-[170] bg-black/80" />
            <Dialog.Content
              aria-describedby={undefined}
              className="fixed inset-4 z-[171] flex flex-col rounded-[var(--radius-dialog)] border border-border bg-popover p-3 text-sm"
            >
              <header className="flex items-center gap-2">
                <Dialog.Title className="mr-auto">{label}</Dialog.Title>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={locked}
                  onClick={() => {
                    setPreview(false)
                    setPicker(true)
                  }}
                >
                  更换图片
                </Button>
                <IconButton aria-label="移除参考图" disabled={locked} onClick={() => void clear()}>
                  <Trash2 />
                </IconButton>
                {overridden && (
                  <Button size="sm" variant="ghost" disabled={locked} onClick={() => void reset()}>
                    使用共享图
                  </Button>
                )}
                <IconButton
                  aria-label="关闭图片预览"
                  disabled={busy}
                  onClick={() => setPreview(false)}
                >
                  <X />
                </IconButton>
              </header>
              <img src={image.url} alt={label} className="mt-3 min-h-0 flex-1 object-contain" />
              {error && <Alert className="pt-2">{error}</Alert>}
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}
    </div>
  )
}
