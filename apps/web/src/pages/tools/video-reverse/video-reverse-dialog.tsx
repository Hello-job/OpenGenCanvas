import { ModelSelectItem } from '@opengencanvas/ui/components/platform/tool-model-picker'
import { modelChoices } from '@opengencanvas/client/lib/models/parameters'
import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ScanEye } from 'lucide-react'
import { APIError, apiErrorMessage } from '@opengencanvas/client/services/api/auth'
import { ModelIcon } from '@opengencanvas/ui/components/icons/model-icon'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Select, SelectContent, SelectTrigger } from '@opengencanvas/ui/components/ui/beui/select'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { MediaToolDialog } from '@/components/platform/media-tool-dialog'
import { agentErrorMessage } from '@/pages/agent'
import {
  createVideoReverse,
  getVideoReverse,
  getVideoReverseModels,
  type VideoReverseInput,
} from '@/services/api/video-reverse'
import { VideoReverseResult } from './video-reverse-result'

type Access = {
  userId: string
  scopeId: string
  writable: boolean
  readable: boolean
  accessError?: string
}
type PanelProps = Access & {
  job?: string
  assetId?: string
  onJob?: (id?: string) => Promise<void>
  showVideo?: boolean
}

function loadPending(
  key: string,
  requestId: string,
  scopeId: string,
): VideoReverseInput | undefined {
  try {
    const raw = sessionStorage.getItem(key)
    const input = raw ? JSON.parse(raw) : null
    if (
      input?.requestId !== requestId ||
      input.scopeId !== scopeId ||
      typeof input.modelId !== 'string' ||
      typeof input.modelRevision !== 'string' ||
      typeof input.videoAssetId !== 'string'
    )
      return undefined
    return input
  } catch {
    return undefined
  }
}
function isActive(status?: string) {
  return status === 'queued' || status === 'running'
}

export function VideoReversePanel({
  userId,
  scopeId,
  job,
  assetId,
  readable,
  writable,
  accessError,
  onJob,
  showVideo,
}: PanelProps) {
  const client = useQueryClient()
  const [modelId, setModelId] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const lock = useRef(false)
  const [pending, setPending] = useState<VideoReverseInput>()
  const storageKey = (id: string) =>
    'opengencanvas:video-reverse:pending:' + JSON.stringify([userId, scopeId, id])
  const catalog = useQuery({
    queryKey: ['video-reverse-models', userId, scopeId],
    queryFn: ({ signal }) => getVideoReverseModels(signal),
    enabled: readable && !job,
    retry: false,
  })
  const models = catalog.data?.models ?? []
  const model = models.find((m) => m.id === modelId) ?? models[0]
  const { options, selectedLabel } = modelChoices(models, model)
  const query = useQuery({
    queryKey: ['video-reverse', userId, scopeId, job],
    queryFn: ({ signal }) => getVideoReverse(scopeId, job!, signal),
    enabled: !!job && readable && !sending,
    retry: false,
    refetchInterval: (q) => (!q.state.error && isActive(q.state.data?.status) ? 1200 : false),
  })
  const task = query.data
  const recoveryKey = job ? storageKey(job) : undefined
  useEffect(() => {
    if (task && recoveryKey) {
      setPending(undefined)
      try {
        sessionStorage.removeItem(recoveryKey)
      } catch {
        /* No persistent draft. */
      }
    }
  }, [task, recoveryKey])
  const original = job
    ? pending?.requestId === job
      ? pending
      : loadPending(storageKey(job), job, scopeId)
    : undefined
  async function submit(input: VideoReverseInput) {
    if (
      lock.current ||
      !onJob ||
      !writable ||
      !assetId ||
      input.videoAssetId !== assetId ||
      input.scopeId !== scopeId
    )
      return
    lock.current = true
    setSending(true)
    setError('')
    setPending(input)
    try {
      try {
        sessionStorage.setItem(storageKey(input.requestId), JSON.stringify(input))
      } catch {
        /* Same-page retry still retains the request. */
      }
      if (job !== input.requestId) await onJob(input.requestId)
      const saved = await createVideoReverse(input)
      client.setQueryData(['video-reverse', userId, scopeId, input.requestId], saved)
    } catch (e) {
      setError(e instanceof Error ? e.message : '视频分析提交失败')
      if (e instanceof APIError && e.status >= 400 && e.status < 500 && e.status !== 408) {
        setPending(undefined)
        try {
          sessionStorage.removeItem(storageKey(input.requestId))
        } catch {
          /* Nothing to recover. */
        }
      }
    } finally {
      lock.current = false
      setSending(false)
    }
  }
  if (accessError) return <FormError>{accessError}</FormError>
  if (!readable) return <Spinner aria-label="读取空间" />
  if (!job && !sending)
    return (
      <>
        {model && (
          <Select value={model.id} onValueChange={setModelId} disabled={!writable}>
            <SelectTrigger aria-label="分析模型">
              <ModelIcon model={model} />
              {selectedLabel}
            </SelectTrigger>
            <SelectContent>
              {options.map((option) => (
                <ModelSelectItem key={option.item.id} option={option} />
              ))}
            </SelectContent>
          </Select>
        )}
        {catalog.isError && (
          <>
            <FormError>{catalog.error.message}</FormError>
            <Button variant="secondary" onClick={() => void catalog.refetch()}>
              重新读取
            </Button>
          </>
        )}
        {catalog.isSuccess && !model && <FormError>当前没有可用于视频反解的视觉模型</FormError>}
        {catalog.isSuccess && model && !catalog.data.available && (
          <FormError>当前空间的视频分析服务暂不可用</FormError>
        )}
        {!assetId && <FormError>原视频已移除或无法读取</FormError>}
        {error && <FormError>{error}</FormError>}
        <Button
          disabled={
            !assetId || !writable || !model || !catalog.data?.available || catalog.isError || !onJob
          }
          onClick={() =>
            model &&
            assetId &&
            void submit({
              scopeId,
              requestId: crypto.randomUUID(),
              modelId: model.id,
              modelRevision: model.revision,
              videoAssetId: assetId,
            })
          }
        >
          <ScanEye />
          开始分析
        </Button>
      </>
    )
  if (sending || query.isPending || (isActive(task?.status) && !query.isError))
    return (
      <div role="status" className="flex items-center gap-2 text-soft">
        <Spinner aria-hidden />
        正在分析画面与运镜
      </div>
    )
  if (query.isError || !task)
    return (
      <>
        <FormError>{error || query.error?.message || '无法读取分析任务'}</FormError>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => void query.refetch()}>
            重新读取
          </Button>
          {onJob &&
            original?.videoAssetId === assetId &&
            original &&
            query.error instanceof APIError &&
            query.error.status === 404 && (
              <Button disabled={!writable} onClick={() => void submit(original)}>
                重试原请求
              </Button>
            )}
          {onJob && !original && (
            <Button
              variant="ghost"
              onClick={() => {
                setError('')
                void onJob()
              }}
            >
              返回编辑
            </Button>
          )}
        </div>
      </>
    )
  if (task.status !== 'succeeded' || !task.prompt?.trim())
    return (
      <>
        <FormError>
          {task.errorCode
            ? task.errorCode.startsWith('script_video_') ||
              task.errorCode === 'script_native_video_delivery_required'
              ? apiErrorMessage(task.errorCode)
              : agentErrorMessage(task.errorCode)
            : '视频分析没有生成提示词'}
        </FormError>
        {onJob && (
          <Button
            variant="secondary"
            onClick={() => {
              setError('')
              void onJob()
            }}
          >
            返回编辑
          </Button>
        )}
      </>
    )
  return (
    <>
      {(showVideo || task.source.id !== assetId) && (
        // User-uploaded media has no caption track.
        // oxlint-disable-next-line jsx-a11y/media-has-caption
        <video
          aria-label="反推原视频"
          controls
          playsInline
          preload="metadata"
          className="max-h-48 w-full rounded-xl bg-black"
          src={task.source.url}
        />
      )}
      <VideoReverseResult
        key={task.requestId}
        {...{ userId, scopeId, writable }}
        job={task.requestId}
        prompt={task.prompt}
      />
    </>
  )
}

export function VideoReverseDialog(props: Access & { job: string; onClose: () => void }) {
  return (
    <MediaToolDialog title="视频反解" busy={false} close={props.onClose} className="max-w-lg">
      <VideoReversePanel {...props} showVideo />
    </MediaToolDialog>
  )
}
