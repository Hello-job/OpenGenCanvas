import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { LayerResult } from './layer-result'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Copy, Download, Globe } from 'lucide-react'
import type { ImageShortcut, CatalogGroup } from '@opengencanvas/client/lib/tool-catalog'
import { apiErrorMessage } from '@opengencanvas/client/services/api/auth'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { readImageToolAsset } from '@/lib/image-tool/services/image-tool'
import { loadCanvas } from '@/pages/canvas/services/canvases'
import { listImageTasks } from '@/services/api/image-generation'
import { imageToolStatus, imageToolTaskActive } from '@/lib/image-tool/generation'
import type { SavedCanvas, SavedNode } from '@/types/canvas'

function relatedNodes(doc: SavedCanvas | undefined, sourceId: string) {
  if (!doc) return []
  const children = new Map<string, string[]>()
  for (const edge of doc.edges) {
    const next = children.get(edge.source)
    if (next) next.push(edge.target)
    else children.set(edge.source, [edge.target])
  }
  const seen = new Set([sourceId]),
    queue = [sourceId]
  for (let i = 0; i < queue.length; i++) {
    for (const id of children.get(queue[i]) ?? [])
      if (!seen.has(id)) {
        seen.add(id)
        queue.push(id)
      }
  }
  return doc.nodes.filter(
    (n) => n.id !== sourceId && seen.has(n.id) && (n.type === 'image' || n.type === 'text'),
  )
}

// Repaint drafts temporarily show the input image before the first generation completes.
function savedOutput(n: SavedNode) {
  return n.result?.id === n.data.repaint?.sourceAssetId ? undefined : n.result
}

export function ShortcutResults({
  userId,
  scopeId,
  canvasId,
  nodeId,
  tool,
  category,
  onNew,
}: {
  userId: string
  scopeId: string
  canvasId: string
  nodeId: string
  tool: ImageShortcut
  category?: CatalogGroup
  onNew: () => void
}) {
  const [copy, setCopy] = useState('')
  const [actionError, setActionError] = useState('')
  const [downloading, setDownloading] = useState(false)
  async function download(href: string, id: string, contentType: string) {
    if (downloading) return
    setDownloading(true)
    setActionError('')
    try {
      const url = URL.createObjectURL(await readImageToolAsset(href))
      const a = window.document.createElement('a')
      a.href = url
      a.download =
        'OpenGenCanvas-' +
        id +
        '.' +
        (contentType === 'image/jpeg' ? 'jpg' : contentType.split('/')[1])
      a.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (e) {
      setActionError(e instanceof Error ? e.message : '下载失败，请重试')
    } finally {
      setDownloading(false)
    }
  }
  const doc = useQuery({
    queryKey: ['quick-tool-results', userId, scopeId, canvasId],
    queryFn: async ({ signal }) => {
      const saved = await loadCanvas(canvasId, signal)
      if (saved.canvas.scopeId !== scopeId) throw new Error('此画布属于其他空间')
      return saved
    },
    retry: false,
    refetchOnMount: 'always',
  })
  const source = doc.data?.nodes.find((n) => n.id === nodeId)
  const derived = relatedNodes(doc.data, nodeId)
  const ids = derived.flatMap((n) =>
    n.type === 'image' && !savedOutput(n) && n.taskId ? [n.taskId] : [],
  )
  const jobs = useQuery({
    queryKey: ['shortcut-image-tasks', userId, scopeId, canvasId, ids],
    enabled: doc.isSuccess && ids.length > 0,
    queryFn: async () => {
      const rows = []
      for (let n = 0; n < ids.length; n += 50)
        rows.push(...(await listImageTasks(ids.slice(n, n + 50), scopeId)).tasks)
      return rows.filter((t) => t.canvasId === canvasId)
    },
    retry: false,
    refetchInterval: (q) => (q.state.data?.some(imageToolTaskActive) ? 2000 : false),
  })
  const editable = !!doc.data?.canvas.canEdit
  const message = doc.error?.message || jobs.error?.message || actionError
  async function copyPrompt(id: string, value: string) {
    try {
      await navigator.clipboard.writeText(value)
      setCopy(id)
      setActionError('')
    } catch {
      setActionError('复制失败，可选中提示词复制')
    }
  }
  return (
    <>
      <Dialog.Title className="font-semibold">{tool.name}</Dialog.Title>
      <section
        aria-label="编辑结果"
        className="flex w-full flex-col items-center gap-4 rounded-3xl bg-card p-5"
      >
        {doc.isPending && <p role="status">读取中…</p>}
        {message && <FormError>{message}</FormError>}
        {(doc.isError || jobs.isError) && (
          <Button
            variant="secondary"
            onClick={() => void (doc.isError ? doc.refetch() : jobs.refetch())}
          >
            重新读取
          </Button>
        )}
        {doc.isSuccess && (
          <>
            {derived.length ? (
              <ul className="grid max-h-[56dvh] w-full gap-3 overflow-auto">
                {derived.map((n) => {
                  const job = jobs.data?.find((t) => t.id === n.taskId && t.nodeId === n.id)
                  const asset =
                    savedOutput(n) ?? (job?.status === 'succeeded' ? job.result : undefined)
                  return (
                    <li
                      key={n.id}
                      className="grid justify-items-start gap-2 rounded-2xl bg-tool-fill p-3"
                    >
                      {n.data.layerComposition ? (
                        <>
                          <LayerResult composition={n.data.layerComposition} />
                          {editable && (
                            <Link
                              to="/canvas/$canvasId"
                              params={{ canvasId }}
                              search={{
                                fromTool: 'layers',
                                category,
                                node: nodeId,
                                viewResult: n.id,
                              }}
                              className="inline-flex min-h-8 items-center rounded-lg px-2 hover:bg-accent"
                            >
                              编辑图层
                            </Link>
                          )}
                        </>
                      ) : asset?.contentType.startsWith('image/') ? (
                        <>
                          <img
                            alt={n.name || '编辑结果'}
                            src={asset.url}
                            className="mx-auto max-h-80 max-w-full rounded-lg object-contain"
                          />
                          {editable &&
                            tool.id === 'panorama' &&
                            n.data.imageRecipe?.id === 'spherical_panorama' && (
                              <Link
                                to="/canvas/$canvasId"
                                params={{ canvasId }}
                                search={{
                                  fromTool: tool.id,
                                  category,
                                  node: nodeId,
                                  viewResult: n.id,
                                }}
                                className="inline-flex min-h-8 items-center gap-2 rounded-lg px-2 hover:bg-accent"
                              >
                                <Globe className="size-3.5" />
                                查看全景
                              </Link>
                            )}
                          <a
                            href={asset.url}
                            download
                            aria-disabled={downloading}
                            onClick={(e) => {
                              e.preventDefault()
                              void download(asset.url, asset.id, asset.contentType)
                            }}
                            className="inline-flex min-h-8 items-center gap-2 rounded-lg px-2 hover:bg-accent"
                          >
                            <Download className="size-3.5" />
                            下载结果
                          </a>
                        </>
                      ) : n.type === 'text' && n.data.text ? (
                        <>
                          <p className="whitespace-pre-wrap select-text">{n.data.text}</p>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => void copyPrompt(n.id, n.data.text)}
                          >
                            <Copy className="size-3.5" />
                            {copy === n.id ? '已复制' : '复制提示词'}
                          </Button>
                        </>
                      ) : (
                        <>
                          <span>{n.name}</span>
                          <span role="status" className="text-soft">
                            {job
                              ? imageToolStatus[job.status]
                              : n.taskId
                                ? jobs.isPending
                                  ? '读取任务中…'
                                  : '任务暂不可用'
                                : '已保存草稿'}
                          </span>
                          {job?.errorCode && (
                            <span className="text-error">{apiErrorMessage(job.errorCode)}</span>
                          )}
                        </>
                      )}
                    </li>
                  )
                })}
              </ul>
            ) : (
              source?.type === 'image' &&
              source.result && (
                <img
                  alt="已保存原图"
                  src={source.result.url}
                  className="max-h-64 max-w-full rounded-2xl object-contain"
                />
              )
            )}
            <div className="flex flex-wrap justify-center gap-2">
              <Link
                to="/canvas/$canvasId"
                params={{ canvasId }}
                search={{
                  edit:
                    editable && source?.type === 'image' && !derived.length ? tool.id : undefined,
                  fromTool: tool.id,
                  category,
                  node: nodeId,
                }}
                className="inline-flex h-9 items-center rounded-lg bg-accent px-3 hover:bg-secondary"
              >
                {editable ? '继续编辑' : '查看画布'}
              </Link>
              {editable && (
                <Button className="h-9 rounded-lg" onClick={onNew}>
                  再编辑一张
                </Button>
              )}
            </div>
          </>
        )}
      </section>
    </>
  )
}
