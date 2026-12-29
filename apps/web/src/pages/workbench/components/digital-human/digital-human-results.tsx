import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { useEffect, useState } from 'react'
import { useQuery, useInfiniteQuery } from '@tanstack/react-query'
import { Download, History } from 'lucide-react'
import { apiErrorMessage } from '@opengencanvas/client/services/api/auth'
import { billingLabel } from '@opengencanvas/client/lib/credits/execution'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { CreationDialog } from '@/components/platform/creation-dialog'
import { imageToolStatus, imageToolTaskActive } from '@/lib/image-tool/generation'
import {
  getDigitalHumanTask,
  listDigitalHumanTasks,
  type DigitalHumanTask,
} from '@/services/api/digital-human'
import { AvatarAudioPlayer } from './digital-human-sources'
import { readImageToolAsset } from '@/lib/image-tool/services/image-tool'

export function DigitalHumanResults({
  userId,
  scopeId,
  active,
  newTask,
  canReuse,
  onReuse,
}: {
  userId: string
  scopeId: string
  active: boolean
  newTask?: DigitalHumanTask
  canReuse: boolean
  onReuse: (task: DigitalHumanTask) => Promise<boolean>
}) {
  const [historyOpen, setHistoryOpen] = useState(false)
  const [selected, setSelected] = useState<DigitalHumanTask>()
  const [downloadError, setDownloadError] = useState('')
  const [downloading, setDownloading] = useState(false)
  useEffect(() => {
    if (newTask) setSelected(newTask)
  }, [newTask])
  const history = useInfiniteQuery({
    queryKey: ['digital-human-tasks', userId, scopeId],
    queryFn: ({ pageParam, signal }) => listDigitalHumanTasks(scopeId, signal, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: active && historyOpen,
    retry: false,
    refetchInterval: (q) =>
      q.state.data?.pages.some((p) => p.tasks.some(imageToolTaskActive)) ? 3000 : false,
  })
  const detail = useQuery({
    queryKey: ['digital-human-task', userId, scopeId, selected?.id],
    queryFn: ({ signal }) => getDigitalHumanTask(scopeId, selected!.id, signal),
    enabled: active && !!selected,
    retry: false,
    refetchInterval: (q) =>
      selected && !q.state.error && imageToolTaskActive(q.state.data ?? selected) ? 2000 : false,
  })
  const task = detail.data ?? selected
  const close = () => {
    setSelected(undefined)
    setDownloadError('')
  }
  async function download(t: DigitalHumanTask) {
    if (!t.result || downloading) return
    setDownloading(true)
    setDownloadError('')
    try {
      const url = URL.createObjectURL(await readImageToolAsset(t.result.url))
      const link = document.createElement('a')
      link.href = url
      link.download = 'OpenGenCanvas-' + t.id + '.mp4'
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (cause) {
      setDownloadError(cause instanceof Error ? cause.message : '下载失败')
    } finally {
      setDownloading(false)
    }
  }
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        aria-label="数字人作品"
        onClick={() => setHistoryOpen(true)}
      >
        <History className="size-3.5" />
      </Button>
      <CreationDialog
        title="数字人作品"
        open={active && historyOpen && !selected}
        onOpenChange={setHistoryOpen}
      >
        {history.isPending && <Spinner aria-label="读取作品" />}
        {history.isSuccess && !history.data.pages[0]?.tasks.length && (
          <span className="text-soft">暂无作品</span>
        )}
        {history.data?.pages
          .flatMap((p) => p.tasks)
          .map((t) => (
            <Button
              key={t.id}
              variant="ghost"
              className="h-auto justify-between gap-3 rounded-xl bg-field p-3 text-left"
              onClick={() => setSelected(t)}
            >
              <span className="min-w-0 flex-1 truncate">{t.digitalHuman.text || t.modelName}</span>
              <span className="shrink-0 text-soft">{imageToolStatus[t.status]}</span>
            </Button>
          ))}
        <FormError>{history.error?.message}</FormError>
        {history.isError && (
          <Button variant="ghost" onClick={() => void history.refetch()}>
            重新读取
          </Button>
        )}
        {history.hasNextPage && (
          <Button
            variant="ghost"
            disabled={history.isFetching}
            onClick={() => void history.fetchNextPage()}
          >
            更多作品
          </Button>
        )}
      </CreationDialog>
      <CreationDialog
        title="数字人作品详情"
        open={active && !!task}
        onOpenChange={(open) => {
          if (!open) close()
        }}
        wide
      >
        {task && (
          <>
            {task.status === 'succeeded' && task.result && (
              // Generated video assets currently do not include caption tracks.
              // oxlint-disable-next-line jsx-a11y/media-has-caption
              <video
                controls
                playsInline
                preload="metadata"
                aria-label="数字人视频"
                src={task.result.url}
                className="max-h-[48dvh] w-full rounded-xl bg-black object-contain"
              />
            )}
            <div className="flex flex-wrap gap-3">
              <strong>{task.modelName}</strong>
              <span role="status">{imageToolStatus[task.status]}</span>
              {task.billing && <span>{billingLabel(task.billing)}</span>}
            </div>
            {task.digitalHuman.text && (
              <p className="break-words whitespace-pre-wrap">{task.digitalHuman.text}</p>
            )}
            {task.digitalHuman.audioAssetId && (
              <AvatarAudioPlayer
                controls
                preload="none"
                aria-label="驱动音频"
                src={'/api/v1/audio-assets/' + encodeURIComponent(task.digitalHuman.audioAssetId)}
              />
            )}
            {task.digitalHuman.motion && (
              <p className="break-words whitespace-pre-wrap text-soft">
                {task.digitalHuman.motion}
              </p>
            )}
            <FormError>
              {detail.error?.message ||
                downloadError ||
                (task.errorCode && apiErrorMessage(task.errorCode))}
            </FormError>
            <div className="flex flex-wrap gap-2">
              {(detail.isError || task.status === 'uncertain') && (
                <Button variant="secondary" onClick={() => void detail.refetch()}>
                  刷新状态
                </Button>
              )}
              {task.status === 'succeeded' && task.result && (
                <Button
                  disabled={downloading}
                  variant="secondary"
                  onClick={() => void download(task)}
                >
                  <Download className="size-3.5" />
                  下载视频
                </Button>
              )}
              <Button
                disabled={!canReuse}
                variant="secondary"
                onClick={async () => {
                  if (await onReuse(task)) {
                    close()
                    setHistoryOpen(false)
                  }
                }}
              >
                复用输入
              </Button>
            </div>
          </>
        )}
      </CreationDialog>
    </>
  )
}
