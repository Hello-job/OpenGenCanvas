import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { useContext, useEffect, useRef, useState } from 'react'
import { useStore } from 'zustand'
import { X, Zap } from 'lucide-react'
import { ModelControls } from '@/pages/canvas/components/model-controls'
import { ImageGenerationContext } from '@/pages/canvas/components/nodes/image/execution-context'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Checkbox } from '@opengencanvas/ui/components/ui/beui/checkbox'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { useImageTasks } from '@/pages/canvas/hooks/use-canvas-image-data'
import type { ScriptNodeController } from '@/pages/canvas/hooks/use-script-node'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import { imageInput, isActiveTask, taskLabel } from '@/pages/canvas/editor/image/generation'
import { modelIssues, selectModel } from '@opengencanvas/client/lib/models/parameters'
import { scriptAssetMedia } from '@/pages/canvas/editor/script/document'
import { cn } from '@opengencanvas/ui/lib/utils'
import { apiErrorMessage } from '@opengencanvas/client/services/api/auth'
import type { ScriptAsset } from '@/types/script'

type AssetState = 'idle' | 'running' | 'succeeded' | 'failed' | 'unknown'
type Runtime = ReturnType<ScriptNodeController['editor']['images']['read']>

function assetState(
  asset: ScriptAsset,
  node: CanvasNode | undefined,
  runtime: Runtime,
  hasMedia: boolean,
): { state: AssetState; label: string; error?: string; resumable?: boolean } {
  if (node) {
    const submission = runtime.submissions[node.id]
    const taskId = runtime.nodeTasks[node.id]
    const task = runtime.tasks[taskId]
    if (submission?.pending) return { state: 'running', label: '提交中' }
    if (submission?.retryable)
      return { state: 'unknown', label: '提交待核对', error: submission.error, resumable: true }
    if (task && isActiveTask(task)) return { state: 'running', label: taskLabel(task) }
    if (submission?.error) return { state: 'failed', label: '提交失败', error: submission.error }
    if (task?.status === 'failed')
      return {
        state: 'failed',
        label: '生成失败',
        error: task.errorCode ? apiErrorMessage(task.errorCode) : undefined,
      }
    if (task?.status === 'uncertain')
      return { state: 'unknown', label: '结果待核对', error: taskLabel(task) }
    if (taskId && !task) return { state: 'unknown', label: '任务同步中' }
    if (task?.status === 'succeeded') return { state: 'succeeded', label: '已完成' }
  }
  if (hasMedia || asset.assetId) return { state: 'succeeded', label: '已完成' }
  return { state: 'idle', label: '待生成' }
}

const roles = [
  ['character', '角色'],
  ['scene', '场景'],
  ['prop', '道具'],
] as const

export function ScriptAssetBatch({
  controller,
  onClose,
}: {
  controller: ScriptNodeController
  onClose: () => void
}) {
  const { editor, doc, node, nodes, assetIds, setAssetIds } = controller
  const execution = useContext(ImageGenerationContext)
  const state = useStore(editor.images.state)
  const tasks = useImageTasks(editor)
  const [working, setWorking] = useState<string | null>(null)
  const [error, setError] = useState('')
  const flight = useRef(false)
  const [hydration] = useState(() => editor.read().hydration)
  const byId = new Map(nodes.map((item) => [item.id, item]))
  const runtime = { ...state, tasks }
  const rows = doc.assets.map((asset) => {
    const candidate = byId.get(asset.imageNodeId ?? '')
    const linked = candidate?.type === 'image' ? candidate : undefined
    const media = scriptAssetMedia(asset, nodes, node.data.scriptAssets)
    const status = assetState(asset, linked, runtime, !!media)
    return {
      asset,
      linked,
      media,
      ...status,
      selectable: !media && !asset.assetId && ['idle', 'failed'].includes(status.state),
    }
  })
  const selectable = rows.filter((row) => row.selectable).map((row) => row.asset.id)
  const selected = assetIds.filter((id) => selectable.includes(id))
  const allSelected = selectable.length > 0 && selected.length === selectable.length
  const busy = working !== null || controller.busy
  const locked = controller.locked || busy
  const settings = controller.settingsFor('image')
  const model = controller.catalog.find((item) => item.id === settings?.modelId)
  const canGenerate =
    !!execution && !!model?.canGenerate && !!settings && !modelIssues(model, settings).length
  const completed = rows.filter((row) => row.state === 'succeeded').length
  const running = rows.filter((row) => row.state === 'running').length
  const configNode: CanvasNode = {
    id: `${node.id}-asset-batch-settings`,
    type: 'image',
    schemaVersion: 1,
    name: '资产图片设置',
    position: { x: 0, y: 0 },
    data: { text: '', prompt: '', generation: settings },
  }

  useEffect(() => {
    // Runtime changes can finish a selection or turn it into an unknown POST.
    // Remove it before another batch; neither state authorizes a new request.
    if (selected.length !== assetIds.length) setAssetIds(selected)
  }, [assetIds, selected, setAssetIds])

  const close = () => {
    if (!flight.current && !controller.busy) onClose()
  }
  const output = async (generate: boolean) => {
    if (flight.current || locked || !selected.length || (generate && !canGenerate)) return
    flight.current = true
    setWorking('batch')
    setError('')
    try {
      await controller.output('assets', generate)
    } catch (cause) {
      controller.fail(cause)
    } finally {
      flight.current = false
      setWorking(null)
    }
  }
  const retry = async (assetId: string, recover: boolean) => {
    if (flight.current || locked || !execution) return
    const current = editor.read()
    const source = current.nodes.find((item) => item.id === node.id)
    const asset = source?.data.script?.assets.find((item) => item.id === assetId)
    const image = current.nodes.find(
      (item) => item.id === asset?.imageNodeId && item.type === 'image',
    )
    if (!current.writable || current.hydration !== hydration || !asset || !image) {
      setError('资产已删除、换绑或当前只读')
      return
    }
    const currentRuntime = editor.images.read()
    const status = assetState(
      asset,
      image,
      currentRuntime,
      !!scriptAssetMedia(asset, current.nodes, source?.data.scriptAssets),
    )
    if (recover ? !status.resumable : status.state !== 'failed') return
    flight.current = true
    setWorking(assetId)
    setError('')
    try {
      // Recovery must reuse the stored admission input, even after a newer edit.
      if (!recover) imageInput(current, controller.catalog, image.id)
      await execution.submit(image.id)
      const submission = editor.images.read().submissions[image.id]
      if (submission?.error) setError(submission.error)
    } catch (cause) {
      controller.fail(cause)
    } finally {
      flight.current = false
      setWorking(null)
    }
  }

  return (
    <Dialog.Root open onOpenChange={(open) => !open && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[150] bg-black/65" />
        <Dialog.Content
          aria-describedby={undefined}
          data-canvas-controls
          className="fixed top-1/2 left-1/2 z-[151] flex max-h-[min(760px,90dvh)] w-[min(800px,calc(100vw-24px))] -translate-x-1/2 -translate-y-1/2 flex-col rounded-[var(--radius-dialog)] border border-border bg-popover text-sm text-foreground"
          onPointerDown={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
          onEscapeKeyDown={(event) => {
            event.preventDefault()
            close()
          }}
          onInteractOutside={(event) => {
            if (busy) event.preventDefault()
          }}
        >
          <header className="flex min-h-14 shrink-0 items-center gap-3 border-b border-line px-4">
            <Dialog.Title className="font-medium">资产批量生成</Dialog.Title>
            {rows.length > 0 && (
              <span className="ml-auto text-muted-foreground" role="status">
                {running ? `${running} 项生成中` : `${completed}/${rows.length} 已完成`}
              </span>
            )}
            <IconButton aria-label="关闭资产批量生成" disabled={busy} onClick={close}>
              <X />
            </IconButton>
          </header>
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
            {!rows.length && <p className="py-6 text-muted-foreground">暂无资产</p>}
            {roles.map(([kind, title]) => {
              const items = rows.filter((row) => row.asset.kind === kind)
              if (!items.length) return null
              return (
                <section key={kind} aria-label={title}>
                  <h3 className="mb-2 text-muted-foreground">{title}</h3>
                  <div className="divide-y divide-line">
                    {items.map((row) => (
                      <div
                        key={row.asset.id}
                        data-asset-id={row.asset.id}
                        data-state={row.state}
                        className="flex min-w-0 items-start gap-2 py-3"
                      >
                        <Checkbox
                          aria-label={`选择资产 ${row.asset.name}`}
                          className="min-h-8 min-w-8 justify-center"
                          checked={selected.includes(row.asset.id)}
                          disabled={locked || !row.selectable}
                          onCheckedChange={(checked) =>
                            setAssetIds(
                              checked
                                ? [...new Set([...selected, row.asset.id])]
                                : selected.filter((id) => id !== row.asset.id),
                            )
                          }
                        />
                        <div className="min-w-0 flex-1 space-y-1 pt-1.5">
                          <p className="truncate font-medium">{row.asset.name}</p>
                          <p className="line-clamp-3 whitespace-pre-wrap text-muted-foreground">
                            {row.linked?.data.prompt || row.asset.description || row.asset.name}
                          </p>
                          {row.error && <p className="break-words text-destructive">{row.error}</p>}
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1">
                          <span
                            className={cn(
                              'inline-flex min-h-8 items-center gap-1 text-muted-foreground',
                              row.state === 'failed' && 'text-destructive',
                            )}
                          >
                            {row.state === 'running' && <Spinner aria-hidden />}
                            {row.label}
                          </span>
                          {row.state === 'failed' && row.linked && (
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={locked || !execution}
                              aria-label={`重试资产 ${row.asset.name}`}
                              onClick={() => void retry(row.asset.id, false)}
                            >
                              重试
                            </Button>
                          )}
                          {row.state === 'unknown' && (
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={busy || !execution || (row.resumable && locked)}
                              aria-label={`核对资产 ${row.asset.name} 原请求`}
                              onClick={() => {
                                if (row.resumable) void retry(row.asset.id, true)
                                else execution?.refresh()
                              }}
                            >
                              {row.resumable ? '核对原请求' : '刷新任务'}
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )
            })}
          </div>
          {(error || controller.error || controller.notice) && (
            <p
              role={error || controller.error ? 'alert' : 'status'}
              className={cn(
                'px-4 pb-3 break-words text-muted-foreground',
                (error || controller.error) && 'text-destructive',
              )}
            >
              {error || controller.error || controller.notice}
            </p>
          )}
          <footer className="flex shrink-0 flex-wrap items-center gap-2 border-t border-line p-4">
            <Checkbox
              aria-label="选择全部资产"
              label="全选"
              className="min-h-8"
              checked={allSelected}
              indeterminate={selected.length > 0 && !allSelected}
              disabled={locked || !selectable.length}
              onCheckedChange={(checked) => setAssetIds(checked ? selectable : [])}
            />
            <span className="text-muted-foreground">{selected.length} 项</span>
            <ModelControls
              node={configNode}
              store={editor}
              modelKind="image"
              portalZIndex={170}
              disabled={locked}
              onModelChange={(id) => {
                const next = controller.catalog.find((item) => item.id === id)
                if (!locked && editor.read().writable && next?.kind === 'image')
                  controller.setImageSettings(selectModel(settings, next))
              }}
              onParameterChange={(key, value) => {
                if (!locked && editor.read().writable && settings)
                  controller.setImageSettings({
                    ...settings,
                    parameters: { ...settings.parameters, [key]: value },
                  })
              }}
            />
            <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
              <Tooltip content="费用估算尚未接入">
                <span
                  aria-label="费用估算不可用"
                  className="inline-flex h-8 items-center gap-1 text-muted-foreground"
                >
                  <Zap className="size-3.5" />—
                </span>
              </Tooltip>
              <Button
                variant="secondary"
                size="sm"
                disabled={locked || !selected.length}
                onClick={() => void output(false)}
              >
                创建资产组
              </Button>
              <Tooltip
                content={
                  !execution
                    ? '生成服务不可用'
                    : !canGenerate
                      ? model?.unavailableReason || '请选择可生成的模型并检查参数'
                      : null
                }
              >
                <Button
                  variant="brand"
                  size="sm"
                  disabled={locked || !selected.length || !canGenerate}
                  onClick={() => void output(true)}
                >
                  {working === 'batch' && <Spinner aria-hidden />}
                  生成选中
                </Button>
              </Tooltip>
            </div>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
