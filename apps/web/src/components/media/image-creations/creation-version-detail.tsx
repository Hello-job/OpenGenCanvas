import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { targetLabel } from '@/lib/image-tool/dedicated-tools'
import { useId, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Check, Download, Eye, History, Image, Pencil, X } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import {
  getImageCreation,
  updateImageCreation,
} from '@/lib/image-creations/services/image-creations'
import {
  creationActive,
  creationTime,
  downloadCreation,
  downloadCreationLongImage,
  versionComplete,
} from '@/lib/image-creations/results'
import { imageToolStatus, imageToolTaskActive } from '@/lib/image-tool/generation'
import { apiErrorMessage } from '@opengencanvas/client/services/api/auth'
import { productShotLabel } from '@opengencanvas/client/lib/product-set/tools'
import { CreationDetail } from './creation-detail'
import type { ImageCreationEditor } from '@/lib/image-creations/hooks/use-image-creation-editor'
import type { ImageCreationVersion } from '@opengencanvas/client/types/image-creations'
import type { ImageToolTask } from '@opengencanvas/client/types/image-tool'
import { cn } from '@opengencanvas/ui/lib/utils'

export function CreationVersionDetail({
  editor: e,
  userId,
  scopeId,
  onBack,
  backLabel = '我的创作',
  onEdit,
}: {
  editor: ImageCreationEditor
  userId: string
  scopeId: string
  onBack: () => void
  backLabel?: string
  onEdit: () => void
}) {
  const historyId = useId()
  const client = useQueryClient()
  const query = useQuery({
    queryKey: ['image-creation', userId, scopeId, e.creationId],
    queryFn: ({ signal }) => getImageCreation(scopeId, e.creationId!, signal),
    retry: false,
    refetchInterval: (state) =>
      state.state.data && creationActive(state.state.data) ? 2000 : 15000,
  })
  const creation = query.data
  const version =
    creation?.versions.find((item) => item.id === e.versionId) ?? creation?.versions[0]
  const [history, setHistory] = useState(true)
  const [preview, setPreview] = useState<ImageToolTask>()
  const [renaming, setRenaming] = useState(false)
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const update = useMutation({
    mutationFn: (input: { title?: string; finalVersionId?: string }) =>
      updateImageCreation(creation!.id, { scopeId, revision: e.raw.creation!.revision, ...input }),
    onSuccess: (value) => {
      e.setCreationRevision(value.revision)
      client.setQueryData(['image-creation', userId, scopeId, value.id], value)
      void client.invalidateQueries({ queryKey: ['image-creations', userId, scopeId] })
      setRenaming(false)
    },
  })
  const locked = e.busy || e.locked || query.isError || update.isPending
  async function download(long = false) {
    if (!version || busy) return
    setBusy(true)
    setError('')
    try {
      if (long) await downloadCreationLongImage(version)
      else await downloadCreation(version)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '导出失败')
    } finally {
      setBusy(false)
    }
  }
  async function choose(value: ImageCreationVersion) {
    if (
      !creation ||
      e.busy ||
      e.submission.pending ||
      update.isPending ||
      query.isError ||
      value.id === version?.id
    )
      return
    e.loadVersion(creation, value)
  }
  if (query.isPending)
    return (
      <div className="grid flex-1 place-items-center">
        <Spinner aria-label="读取创作中" />
      </div>
    )
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-3">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft className="size-3.5" />
          {backLabel}
        </Button>
        <span className="min-w-0 flex-1 truncate">{creation?.title}</span>
        <IconButton
          aria-label="修改创作名称"
          disabled={locked}
          onClick={() => {
            setTitle(creation?.title ?? '')
            setRenaming(true)
          }}
        >
          <Pencil />
        </IconButton>
        <span className="text-soft">V{version?.number ?? 1}</span>
        <IconButton
          aria-label="下载整组"
          disabled={busy || !version || !versionComplete(version)}
          onClick={() => void download()}
        >
          <Download />
        </IconButton>
        {version?.template.productTool === 'detail-page' && (
          <Button
            variant="secondary"
            disabled={busy || !versionComplete(version)}
            onClick={() => void download(true)}
          >
            下载长图
          </Button>
        )}
        <IconButton
          aria-label="版本记录"
          aria-expanded={history}
          aria-controls={historyId}
          onClick={() => setHistory((value) => !value)}
        >
          <History />
        </IconButton>
      </div>
      <div className="px-5">
        <FormError>{query.error?.message || update.error?.message || error}</FormError>
        {(query.isError || update.isError || e.submission.conflict) && (
          <Button
            variant="ghost"
            onClick={async () => {
              void query.refetch().then(({ data, isSuccess }) => {
                if (!isSuccess) return
                const next =
                  data?.versions.find((item) => item.id === e.versionId) ?? data?.versions[0]
                if (data && next) {
                  e.loadVersion(data, next)
                  update.reset()
                  if (e.submission.conflict) e.submission.clearConflict()
                }
              })
            }}
          >
            重新读取创作
          </Button>
        )}
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto xl:flex-row">
        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto p-5">
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-3">
            {version?.tasks.map((task, index) => (
              <article key={`${index}:${task.id}`} className="group relative min-w-0">
                <Button
                  variant="ghost"
                  pressScale={1}
                  disabled={locked}
                  aria-pressed={e.selected === index + 1}
                  aria-label={`编辑第${index + 1}张图片`}
                  onClick={() => {
                    e.setSelected(index + 1)
                    e.patch({ creation: { ...e.raw.creation!, slots: [index + 1] } })
                    onEdit()
                  }}
                  className={cn(
                    'block h-auto w-full overflow-hidden rounded-xl border border-transparent p-0',
                    e.selected === index + 1 && 'border-contrast/70',
                  )}
                >
                  {task.result ? (
                    <img
                      src={task.result.url}
                      alt=""
                      className="aspect-square w-full object-contain"
                    />
                  ) : (
                    <span className="grid aspect-square place-items-center bg-field">
                      {imageToolTaskActive(task) ? (
                        <Spinner aria-label={imageToolStatus[task.status]} />
                      ) : (
                        <Image
                          aria-label={imageToolStatus[task.status]}
                          className="size-12 text-muted-foreground"
                        />
                      )}
                    </span>
                  )}
                </Button>
                <IconButton
                  aria-label={`查看第${index + 1}张详情`}
                  onClick={() => setPreview(task)}
                  className="absolute top-2 right-2 bg-black/60 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 max-lg:opacity-100"
                >
                  <Eye />
                </IconButton>
                <div className="mt-2 flex items-center justify-between gap-2 text-soft">
                  <span>
                    {String(index + 1).padStart(2, '0')}{' '}
                    {version?.input.creation?.targets?.[index]
                      ? targetLabel(version.input.creation.targets[index])
                      : task.productSet
                        ? productShotLabel(task.productSet.shot)
                        : ''}
                  </span>
                  {task.status !== 'succeeded' && <span>{imageToolStatus[task.status]}</span>}
                </div>
                {task.errorCode && <FormError>{apiErrorMessage(task.errorCode)}</FormError>}
              </article>
            ))}
          </div>
        </div>
        {history && (
          <aside
            id={historyId}
            aria-label="版本记录"
            className="order-first shrink-0 border-b border-line p-4 xl:order-last xl:w-60 xl:overflow-y-auto xl:border-b-0 xl:border-l"
          >
            <div className="mb-4 flex items-center justify-between">
              <span>版本记录</span>
              <IconButton aria-label="关闭版本记录" onClick={() => setHistory(false)}>
                <X />
              </IconButton>
            </div>
            <div className="flex gap-3 overflow-x-auto xl:flex-col">
              {creation?.versions.map((item) => (
                <div
                  key={item.id}
                  className={cn(
                    'w-52 shrink-0 rounded-xl border border-transparent p-2 xl:w-full',
                    version?.id === item.id && 'border-contrast/60',
                  )}
                >
                  <Button
                    variant="ghost"
                    disabled={e.busy || !!e.submission.pending || update.isPending || query.isError}
                    aria-pressed={version?.id === item.id}
                    className="block h-auto w-full p-0 text-left"
                    onClick={() => choose(item)}
                  >
                    <span className="grid h-16 grid-cols-3 gap-1 overflow-hidden rounded-lg bg-field">
                      {item.tasks.slice(0, 3).map((task, index) =>
                        task.result ? (
                          <img
                            key={index}
                            src={task.result.url}
                            alt=""
                            className="size-full object-cover"
                          />
                        ) : (
                          <span key={index} className="grid place-items-center">
                            <Image className="size-3.5 text-soft" />
                          </span>
                        ),
                      )}
                    </span>
                    <span className="mt-2 flex items-center justify-between">
                      <span>V{item.number}</span>
                      {version?.id === item.id && <Check className="size-3.5" />}
                    </span>
                    <span className="mt-1 flex flex-wrap items-center justify-between gap-2 text-soft">
                      <time dateTime={item.createdAt}>
                        {creationTime.format(new Date(item.createdAt))}
                      </time>
                      {creation.finalVersionId === item.id && <span>当前成品</span>}
                    </span>
                  </Button>
                  {version?.id === item.id && creation.finalVersionId !== item.id && (
                    <Button
                      variant="secondary"
                      disabled={locked || !versionComplete(item)}
                      className="mt-3 h-8 w-full"
                      onClick={() => update.mutate({ finalVersionId: item.id })}
                    >
                      设为成品
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </aside>
        )}
      </div>
      <Dialog.Root open={renaming} onOpenChange={(open) => !update.isPending && setRenaming(open)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
          <Dialog.Content
            aria-describedby={undefined}
            className="fixed top-1/3 left-1/2 z-50 w-[min(90vw,24rem)] -translate-x-1/2 space-y-4 rounded-[var(--radius-dialog)] border border-border bg-popover p-5"
          >
            <Dialog.Title>创作名称</Dialog.Title>
            <form
              onSubmit={(event) => {
                event.preventDefault()
                update.mutate({ title: title.trim() })
              }}
              className="space-y-4"
            >
              <Input
                aria-label="创作名称"
                maxLength={120}
                value={title}
                disabled={update.isPending}
                onChange={(event) => setTitle(event.target.value)}
              />
              <FormError>{update.error?.message}</FormError>
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  disabled={update.isPending}
                  onClick={() => setRenaming(false)}
                >
                  取消
                </Button>
                <Button type="submit" disabled={update.isPending || !title.trim()}>
                  保存
                </Button>
              </div>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      {preview && (
        <CreationDetail
          task={version?.tasks.find((task) => task.id === preview.id) ?? preview}
          userId={userId}
          scopeId={scopeId}
          model={e.models.find((item) => item.id === preview.modelId)}
          writable={!e.locked}
          reuseDisabled={e.busy}
          onClose={() => setPreview(undefined)}
          onReturnFocus={() => {}}
          onUsePrompt={(prompt) => {
            e.patch({ prompt })
            onEdit()
            setPreview(undefined)
          }}
          onReference={(asset) => {
            e.references.addAsset(asset)
            onEdit()
            setPreview(undefined)
          }}
          onReuse={(input) => {
            e.reuseLegacy(input)
            onEdit()
            setPreview(undefined)
          }}
        />
      )}
    </div>
  )
}
