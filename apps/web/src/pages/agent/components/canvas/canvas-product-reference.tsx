import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { useContext, useEffect, useRef, useState } from 'react'
import { useBlocker } from '@tanstack/react-router'
import { useReactFlow } from '@xyflow/react'
import { ImagePlus, X } from 'lucide-react'
import { PersistenceContext, useCanvasEditor } from '@/pages/canvas/components/context'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { createMediaUploadOperation } from '@/pages/canvas/editor/media/upload-operation'
import { uploadCanvasMedia } from '@/services/api/media-assets'

export function CanvasProductReference({
  assetId,
  disabled,
  onChange,
  onBusyChange,
}: {
  assetId?: string
  disabled: boolean
  onChange: (assetId?: string) => void
  onBusyChange: (busy: boolean) => void
}) {
  const confirmAction = useAppConfirmation()

  const editor = useCanvasEditor()
  const persistence = useContext(PersistenceContext)
  const flow = useReactFlow()
  const input = useRef<HTMLInputElement>(null)
  const operation = useRef<ReturnType<typeof createMediaUploadOperation> | null>(null)
  const mounted = useRef(true)
  const running = useRef(false)
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      operation.current?.dispose()
    }
  }, [])
  useBlocker({
    shouldBlockFn: async () => pending && !(await confirmAction('商品图尚未保存，仍要离开？')),
    enableBeforeUnload: pending,
  })
  async function run() {
    if (!operation.current || running.current) return
    running.current = true
    setBusy(true)
    onBusyChange(true)
    setError('')
    try {
      const id = await operation.current.run()
      const node = editor.read().nodes.find((item) => item.id === id)
      if (!node?.data.result || node.type !== 'image') throw new Error('商品图已删除，请重新上传')
      onChange(node.data.result.id)
      operation.current.dispose()
      operation.current = null
      setPending(false)
      onBusyChange(false)
    } catch (e) {
      if (mounted.current) setError(e instanceof Error ? e.message : '上传失败')
    } finally {
      running.current = false
      if (mounted.current) {
        setBusy(false)
      }
    }
  }
  return (
    <div className="mb-2 flex flex-wrap items-center gap-2">
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="sr-only"
        aria-label="选择商品图"
        disabled={disabled || busy || pending}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (!file || !persistence) return
          if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
            setError('请选择 PNG、JPEG 或 WebP 图片')
            return
          }
          const point = flow.screenToFlowPosition({
            x: window.innerWidth / 2,
            y: window.innerHeight / 2,
          })
          operation.current = createMediaUploadOperation(
            editor,
            persistence.controller,
            file,
            point,
            uploadCanvasMedia,
          )
          setPending(true)
          onBusyChange(true)
          void run()
        }}
      />
      <Button
        variant="ghost"
        size="sm"
        disabled={disabled || busy || pending}
        onClick={() => input.current?.click()}
      >
        <ImagePlus className="size-3.5" /> {assetId ? '更换商品图' : '上传商品图'}
      </Button>
      {assetId && <span className="text-soft">商品图已选择</span>}
      {assetId && (
        <IconButton
          aria-label="移除商品参考图"
          disabled={disabled || busy}
          onClick={() => onChange(undefined)}
        >
          <X />
        </IconButton>
      )}
      {busy && <span role="status">正在保存商品图…</span>}
      {error && <FormError>{error}</FormError>}
      {error && pending && (
        <Button variant="ghost" size="sm" disabled={busy} onClick={() => void run()}>
          重试保存
        </Button>
      )}
      {error && pending && (
        <Button
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={() => {
            operation.current?.dispose()
            operation.current = null
            setPending(false)
            onBusyChange(false)
            setError('')
          }}
        >
          取消
        </Button>
      )}
    </div>
  )
}
