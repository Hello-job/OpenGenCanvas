import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { useContext, useEffect, useRef, useState } from 'react'
import { useStore } from 'zustand'
import { FolderOpen, ImagePlus, Plus } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { ErrorToast } from '@opengencanvas/ui/components/ui/toast-provider'
import { useCanvasEditor, PersistenceContext } from '@/pages/canvas/components/context'
import { ImageLibraryDialog } from '@/components/platform/image-library-dialog'
import { directorMenuClass } from '@/pages/canvas/director/components/conversation/conversation-header'
import { createMediaUploadOperation } from '@/pages/canvas/editor/media/upload-operation'
import { resolveDirectorPanoramaConnection } from '@/pages/canvas/director/scene/document'
import { uploadCanvasMedia } from '@/services/api/media-assets'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import type { ImageAsset } from '@opengencanvas/client/types/image-generation'

export function DirectorReferencePicker({
  node,
  container,
  disabled,
  onBusy,
}: {
  node: CanvasNode
  container?: HTMLElement | null
  disabled: boolean
  onBusy: (busy: boolean) => void
}) {
  const editor = useCanvasEditor()
  const persistence = useContext(PersistenceContext)?.controller
  const scopeId = useStore(editor.session, (state) => state.scopeId)
  const [open, setOpen] = useState(false)
  const [library, setLibrary] = useState(false)
  const [error, setError] = useState<{ message: string; retry: boolean } | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const operation = useRef<ReturnType<typeof createMediaUploadOperation> | null>(null)
  const mounted = useRef(true)
  const lock = useRef(false)
  const [busy, setBusy] = useState(false)
  const position = { x: node.position.x - 380, y: node.position.y }
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      operation.current?.dispose()
    }
  }, [])
  function checkTarget() {
    const state = editor.read()
    if (!mounted.current || !state.writable || !state.nodes.some((item) => item.id === node.id))
      throw new Error('导演台已删除或当前只读')
    if (resolveDirectorPanoramaConnection(node.id, state.nodes, state.edges))
      throw new Error('场景已有参考图')
    return state
  }
  async function attach(asset?: ImageAsset) {
    if (lock.current || !persistence) return
    lock.current = true
    onBusy(true)
    setBusy(true)
    setError(null)
    try {
      let sourceId: string | undefined
      if (asset) {
        await persistence.beforeOperation()
        const state = checkTarget()
        sourceId = state.nodes.find(
          (item) =>
            item.type === 'image' &&
            item.data.result?.id === asset.id &&
            !item.data.layerComposition,
        )?.id
        if (!sourceId) {
          sourceId = crypto.randomUUID()
          editor.commands.insertNode({
            id: sourceId,
            type: 'image',
            schemaVersion: 1,
            name: '参考图',
            position,
            data: { text: '', prompt: '', result: asset },
          })
        }
      } else {
        checkTarget()
        sourceId = await operation.current?.run()
      }
      if (!sourceId) return
      checkTarget()
      editor.commands.connect(sourceId, node.id)
      const state = editor.read()
      if (!state.edges.some((edge) => edge.source === sourceId && edge.target === node.id)) {
        throw new Error('无法将参考图连接到导演台')
      }
      editor.commands.select(node.id)
      operation.current?.dispose()
      operation.current = null
      await persistence.flush()
    } catch (cause) {
      if (mounted.current)
        setError({
          message: cause instanceof Error ? cause.message : '添加参考图失败',
          retry: !!operation.current,
        })
    } finally {
      lock.current = false
      if (mounted.current) {
        setBusy(false)
        onBusy(false)
      }
    }
  }
  return (
    <>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        aria-label="上传参考图"
        className="hidden"
        onChange={(e) => {
          const file = e.currentTarget.files?.[0]
          e.currentTarget.value = ''
          if (!file || !persistence || lock.current) return
          if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
            setError({ message: '请选择 PNG、JPEG 或 WebP 图片', retry: false })
            return
          }
          operation.current?.dispose()
          operation.current = createMediaUploadOperation(
            editor,
            persistence,
            file,
            position,
            uploadCanvasMedia,
          )
          void attach()
        }}
      />
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger asChild>
          <IconButton
            className="size-8"
            aria-label="添加素材"
            disabled={disabled || busy || !persistence}
          >
            {busy ? <Spinner aria-hidden /> : <Plus />}
          </IconButton>
        </Popover.Trigger>
        <Popover.Portal container={container}>
          <Popover.Content
            cornerRadius="menu"
            side="top"
            align="start"
            sideOffset={6}
            className={directorMenuClass}
            aria-label="添加素材"
          >
            <Button
              variant="ghost"
              size="sm"
              className="w-full justify-start"
              onClick={() => {
                setOpen(false)
                input.current?.click()
              }}
            >
              <ImagePlus />
              本地上传
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="w-full justify-start"
              disabled={!scopeId}
              onClick={() => {
                setOpen(false)
                setLibrary(true)
              }}
            >
              <FolderOpen />
              素材库
            </Button>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      {library && scopeId && (
        <ImageLibraryDialog
          open
          onOpenChange={setLibrary}
          scopeId={scopeId}
          userId={scopeId}
          container={container}
          disabled={disabled || busy}
          onPick={(asset) => void attach(asset)}
        />
      )}
      {error && (
        <ErrorToast
          message={error.message}
          action={error.retry ? { label: '重试上传', onClick: () => void attach() } : undefined}
        />
      )}
    </>
  )
}
