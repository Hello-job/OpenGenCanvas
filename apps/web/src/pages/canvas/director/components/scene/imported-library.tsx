import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { useContext, useRef, useState } from 'react'
import { Box, ChevronLeft, ChevronRight, Upload } from 'lucide-react'
import { useStore } from 'zustand'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { APIError } from '@opengencanvas/client/services/api/auth'
import { PersistenceContext, useCanvasEditor } from '@/pages/canvas/components/context'
import { useDirectorDeskSessionStore as session } from '@/pages/canvas/director/store/director-session'
import {
  listDirectorImports,
  uploadDirectorImport,
  type DirectorImportInput,
} from '@/pages/canvas/director/services/director-imports'
import type { StudioAsset } from '@/types/studio'

const batchSize = 25
export function DirectorImportedLibrary({
  kind,
  onClose,
}: {
  kind: '角色' | '道具'
  onClose?: () => void
}) {
  const category = kind === '角色' ? 'character' : 'prop'
  const [offset, setOffset] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const [retry, setRetry] = useState<{ file: File; input: DirectorImportInput } | null>(null)
  const uploads = useRef(false)
  const editor = useCanvasEditor()
  const persistence = useContext(PersistenceContext)
  const scopeId = useStore(editor.session, (s) => s.scopeId)
  const writable = useStore(editor.session, (s) => s.writable)
  const activeNode = session((s) => s.activeNodeId)
  const editable = session((s) => s.editable && !s.videoExporting)
  const canEdit = Boolean(
    persistence && activeNode && writable && editable && scopeId?.startsWith('personal:'),
  )
  const queryClient = useQueryClient()
  const libraryKey = ['director-imports', scopeId, category] as const
  const library = useQuery({
    queryKey: [...libraryKey, offset],
    queryFn: ({ signal }) => listDirectorImports(category, offset, signal),
    enabled: !!scopeId?.startsWith('personal:'),
    retry: false,
  })
  const place = (asset: StudioAsset) => {
    if (!canEdit || !activeNode || session.getState().activeNodeId !== activeNode) return
    session.getState().addObject({
      id: crypto.randomUUID(),
      kind: 'model',
      name: asset.name.replace(/\.glb$/i, '') || kind,
      modelAssetId: asset.id,
      modelProjectId: asset.projectId,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      color: '#ffffff',
      visible: true,
    })
    onClose?.()
  }
  const upload = async (file: File) => {
    if (uploads.current || !canEdit || !persistence || !activeNode) return
    if (!file.name.toLowerCase().endsWith('.glb') || file.size > 30 * 1024 * 1024) {
      setError('请选择 30 MB 以内的 GLB 模型')
      return
    }
    uploads.current = true
    setBusy(true)
    setError('')
    try {
      let operation = retry
      if (!operation || operation.file !== file) {
        const access = await persistence.controller.beforeOperation()
        const doc = editor.read().nodes.find((n) => n.id === activeNode)?.data.director
        if (!doc || session.getState().activeNodeId !== activeNode || !editor.read().writable)
          throw new Error('导演台已关闭或失去编辑资格')
        operation = {
          file,
          input: {
            kind: category,
            nodeId: activeNode,
            requestId: crypto.randomUUID(),
            canvasId: access.canvasId,
            canvasRevision: access.canvasRevision,
            sessionId: access.sessionId,
            leaseGeneration: access.leaseGeneration,
            documentUpdatedAt: doc.updatedAt,
          },
        }
        setRetry(operation)
      }
      await uploadDirectorImport(file, operation.input)
      setRetry(null)
      setOffset(0)
      await queryClient.invalidateQueries({ queryKey: libraryKey })
    } catch (e) {
      if (e instanceof APIError && e.status >= 400 && e.status < 500) {
        setRetry(null)
        if (e.status === 409 || e.status === 423)
          await persistence.controller.rejectExternalWrite(e)
      }
      setError(e instanceof Error ? e.message : '模型上传失败')
    } finally {
      uploads.current = false
      setBusy(false)
    }
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <input
        ref={input}
        type="file"
        accept=".glb,model/gltf-binary"
        aria-label={'上传' + kind + ' GLB 文件'}
        className="hidden"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (file) void upload(file)
        }}
      />
      <Button
        size="sm"
        variant="secondary"
        className="w-full gap-2"
        disabled={!canEdit || busy}
        onClick={() => input.current?.click()}
      >
        {busy ? <Spinner aria-hidden /> : <Upload />}
        上传{kind}
      </Button>
      {(error || library.isError) && (
        <Alert className="flex items-center gap-2 text-error">
          {error || '模型读取失败'}
          {(retry || library.isError) && (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                if (retry) void upload(retry.file)
                else void library.refetch()
              }}
            >
              重试
            </Button>
          )}
        </Alert>
      )}
      <div className="grid min-h-0 grid-cols-2 content-start gap-2 overflow-y-auto">
        {library.data?.assets.map((asset) => (
          <Button
            key={asset.id}
            aria-label={asset.name}
            title={asset.name}
            size="sm"
            variant="ghost"
            disabled={!canEdit || busy}
            onClick={() => place(asset)}
            className="h-auto min-w-0 flex-col gap-2 bg-accent px-2 py-3"
          >
            <Box className="size-3.5" />
            <span className="max-w-full truncate">{asset.name}</span>
          </Button>
        ))}
      </div>
      {(offset > 0 || library.data?.assets.length === batchSize) && (
        <div className="mt-auto flex justify-end gap-1">
          <IconButton
            aria-label="上一页模型"
            disabled={offset === 0}
            onClick={() => setOffset(offset - batchSize)}
          >
            <ChevronLeft />
          </IconButton>
          <IconButton
            aria-label="下一页模型"
            disabled={library.data?.assets.length !== batchSize}
            onClick={() => setOffset(offset + batchSize)}
          >
            <ChevronRight />
          </IconButton>
        </div>
      )}
    </div>
  )
}
