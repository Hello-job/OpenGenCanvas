import { useToolWorkspace } from './tools/workspace-context'
import { createContext, useContext, useState } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { useCanvasNodeWritable, useCanvasEditor, PersistenceContext } from './context'
import { useImageNodeTask } from '../hooks/use-canvas-image-data'
import { isActiveTask } from '../editor/image/generation'
import { listMediaAssets, uploadCanvasMedia } from '@/services/api/media-assets'
import { validateMediaFile } from '../editor/media/files'
import type { CanvasNode } from '../editor/document'
import type { MediaAsset } from '@/types/media'

export const NodeUploadContext = createContext<((node: CanvasNode, file: File) => void) | null>(
  null,
)
const imageTypes = 'image/png,image/jpeg,image/webp'
export function NodeMediaActions({ node }: { node: CanvasNode }) {
  const editor = useCanvasEditor()
  const writable = useCanvasNodeWritable(node.id)
  const upload = useContext(NodeUploadContext)
  const openWorkspace = useToolWorkspace()
  const task = useImageNodeTask(editor, node.id)
  const [error, setError] = useState('')
  if (!writable || isActiveTask(task) || !upload) return null
  return (
    <div className="nodrag nopan absolute bottom-2 left-2 z-10 flex items-center gap-1 rounded-control bg-panel px-1 text-sm shadow-panel group-has-[.node-credit-shortfall]/node:hidden">
      {node.type === 'video' && !node.data.result && (
        <Button
          variant="ghost"
          className="h-8 px-2"
          onClick={() => openWorkspace('video.timeline', node.id)}
        >
          视频剪辑
        </Button>
      )}
      {node.data.authoring?.svg && (
        <Button
          variant="ghost"
          className="h-8 px-2"
          onClick={() => openWorkspace('image.vector', node.id)}
        >
          编辑矢量
        </Button>
      )}
      {node.data.result ? (
        <Button
          variant="ghost"
          className="h-8 px-2"
          onClick={() => {
            try {
              editor.commands.replaceMedia(node.id, undefined, node.data.result?.id)
              setError('')
            } catch (e) {
              setError(e instanceof Error ? e.message : '无法清空结果')
            }
          }}
        >
          清空结果
        </Button>
      ) : (
        <label className="flex h-8 cursor-pointer items-center px-2">
          本地上传
          <input
            type="file"
            className="sr-only"
            accept={
              node.type === 'image'
                ? imageTypes
                : node.type === 'video'
                  ? 'video/*'
                  : 'audio/mpeg,audio/wav,.wav,.mp3'
            }
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) upload(node, file)
              e.target.value = ''
            }}
          />
        </label>
      )}
      {error && <Alert className="text-error">{error}</Alert>}
    </div>
  )
}

export function StoryMediaActions({
  group,
  slot,
  node,
  close,
}: {
  group: string
  slot: number
  node?: CanvasNode
  close: () => void
}) {
  const editor = useCanvasEditor()
  const persistence = useContext(PersistenceContext)
  const [open, setOpen] = useState(false),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const { scopeId, hydration } = editor.read()
  const history = useInfiniteQuery({
    queryKey: ['story-media', scopeId],
    enabled: open && !!scopeId,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) => listMediaAssets(scopeId!, 'image', pageParam, signal),
    getNextPageParam: (page) => page.nextCursor,
  })
  async function choose(input: File | MediaAsset) {
    if (!persistence || busy) return
    setBusy(true)
    setError('')
    try {
      if (input instanceof File && validateMediaFile(input) !== 'image')
        throw new Error('请选择图片')
      const asset =
        input instanceof File
          ? await uploadCanvasMedia(
              {
                ...(await persistence.controller.beforeOperation()),
                requestId: crypto.randomUUID(),
                kind: 'image',
                purpose: 'upload',
              },
              input,
            )
          : input
      const state = editor.read(),
        grid = state.nodes.find((n) => n.id === group)?.data.storyboard
      if (
        state.hydration !== hydration ||
        !editor.canEditNode(group) ||
        !grid ||
        slot >= grid.slots.length ||
        (grid.slots[slot] ?? undefined) !== node?.id
      )
        throw new Error('分镜位置已变化，请重试')
      if (node) editor.commands.replaceMedia(node.id, asset, node.data.result?.id)
      else editor.commands.assignStorySlot(group, slot, undefined, asset)
      await persistence.controller.flush()
      close()
    } catch (e) {
      setError(e instanceof Error ? e.message : '无法添加图片')
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <label className="flex h-9 cursor-pointer items-center px-3">
        {busy ? '保存中…' : node ? '上传替换' : '本地上传'}
        <input
          disabled={busy}
          className="sr-only"
          type="file"
          accept={imageTypes}
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) void choose(file)
            e.target.value = ''
          }}
        />
      </label>
      <Button
        variant="ghost"
        className="h-9 justify-start px-3"
        disabled={busy}
        onClick={() => setOpen(!open)}
      >
        从历史素材选择
      </Button>
      {open && (
        <div className="grid grid-cols-3 gap-1">
          {history.data?.pages
            .flatMap((page) => page.items)
            .map(({ asset }) => (
              <button
                type="button"
                key={asset.id}
                disabled={busy}
                onClick={() => void choose(asset)}
              >
                <img
                  className="aspect-square w-full rounded-control object-cover"
                  src={asset.url}
                  alt="选择历史图片"
                  loading="lazy"
                />
              </button>
            ))}
          <div className="col-span-3 text-sm">
            {history.isLoading ? (
              '加载中…'
            ) : history.isError ? (
              <button onClick={() => void history.refetch()}>读取失败，重试</button>
            ) : history.hasNextPage ? (
              <button disabled={history.isFetching} onClick={() => void history.fetchNextPage()}>
                更多
              </button>
            ) : !history.data?.pages[0]?.items.length ? (
              '暂无历史图片'
            ) : null}
          </div>
        </div>
      )}
      {error && <Alert className="text-error">{error}</Alert>}
    </>
  )
}
