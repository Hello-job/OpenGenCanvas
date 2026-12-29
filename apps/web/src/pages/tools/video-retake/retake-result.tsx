import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { useEffect, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Download } from 'lucide-react'
import { Button, ButtonLink } from '@opengencanvas/ui/components/ui/beui/button/base'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { apiErrorMessage } from '@opengencanvas/client/services/api/auth'
import { imageToolStatus, imageToolTaskActive } from '@/lib/image-tool/generation'
import { replaceVideoSelection } from '@/lib/video-tool/selection-edit'
import {
  getVideoToolTask,
  getVideoToolInput,
  uploadVideoReference,
} from '@/lib/video-tool/services/video-tool'
import type { VideoToolReuse } from '@/types/video-tool'
import { MediaToolDialog } from '@/components/platform/media-tool-dialog'
import { videoTime } from './retake-dialog'

export function RetakeResult({
  scopeId,
  userId,
  job,
  close,
  onEdit,
  writable,
}: {
  scopeId: string
  userId: string
  job: string
  close: () => void
  onEdit: (reuse: VideoToolReuse) => void
  writable: boolean
}) {
  const client = useQueryClient()
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [saveError, setSaveError] = useState('')
  const full = useRef<Blob | null>(null)
  const savingLock = useRef(false)
  async function save() {
    if (!full.current || !writable || savingLock.current) return
    savingLock.current = true
    setSaving(true)
    setSaveError('')
    try {
      await uploadVideoReference(scopeId, job, full.current)
      setSaved(true)
      void client.invalidateQueries({ queryKey: ['media-library', userId, scopeId, 'video'] })
      void client.invalidateQueries({ queryKey: ['video-tool-library', userId, scopeId] })
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : '成片保存失败')
    } finally {
      savingLock.current = false
      setSaving(false)
    }
  }
  const taskQuery = useQuery({
    queryKey: ['video-tool', userId, scopeId, 'retake-task', job],
    queryFn: ({ signal }) => getVideoToolTask(scopeId, job, signal),
    refetchInterval: (q) => (q.state.data && imageToolTaskActive(q.state.data) ? 1500 : false),
    retry: false,
  })
  const inputQuery = useQuery({
    queryKey: ['video-tool', userId, scopeId, 'retake-input', job],
    queryFn: ({ signal }) => getVideoToolInput(scopeId, job, signal),
    enabled: !!taskQuery.data?.retake,
    retry: false,
  })
  const task = taskQuery.data,
    source = inputQuery.data?.retakeSource,
    replacement = task?.result
  const metadata = task?.retake
  const [version, setVersion] = useState<'original' | 'edited'>('edited')
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  const [attempt, retry] = useState(0)
  const player = useRef<HTMLVideoElement>(null)
  const position = useRef({ time: 0, play: false })
  const start = metadata?.startMs,
    end = metadata?.endMs
  useEffect(() => {
    if (!source || !replacement || start === undefined || end === undefined) return
    const controller = new AbortController()
    let local = ''
    setError('')
    setUrl('')
    position.current = { time: start / 1000, play: false }
    void replaceVideoSelection(source, replacement, [start / 1000, end / 1000], controller.signal)
      .then((blob) => {
        if (!controller.signal.aborted) {
          full.current = blob
          local = URL.createObjectURL(blob)
          setUrl(local)
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e instanceof Error ? e.message : '成片合成失败')
      })
    return () => {
      controller.abort()
      full.current = null
      if (local) URL.revokeObjectURL(local)
    }
  }, [source, replacement, start, end, attempt])
  function show(next: typeof version) {
    if (next === version) return
    const v = player.current
    if (v) position.current = { time: v.currentTime, play: !v.paused }
    setVersion(next)
  }
  const readError =
    taskQuery.error?.message ||
    inputQuery.error?.message ||
    (task && !metadata ? '此任务没有局部重拍记录' : '') ||
    (inputQuery.data && !source ? '无法读取原片' : '')
  return (
    <MediaToolDialog title="视频局部重拍" busy={saving} close={close}>
      <div className="flex flex-wrap items-center gap-2">
        {(['original', 'edited'] as const).map((v, i) => (
          <Button
            key={v}
            size="sm"
            variant={version === v ? 'secondary' : 'ghost'}
            aria-pressed={version === v}
            disabled={i === 0 ? !source : !url}
            onClick={() => show(v)}
          >
            {i === 0 ? '原片' : '重拍效果'}
          </Button>
        ))}
        {metadata && (
          <span className="ml-auto text-muted-foreground tabular-nums">
            重拍片段 {videoTime(metadata.startMs / 1000)}–{videoTime(metadata.endMs / 1000)}
          </span>
        )}
      </div>
      {(version === 'original' ? source?.url : url) ? (
        // Uploaded and generated assets have no caption track.
        // oxlint-disable-next-line jsx-a11y/media-has-caption
        <video
          ref={player}
          key={version}
          src={version === 'original' ? source?.url : url}
          controls
          playsInline
          preload="auto"
          aria-label={version === 'original' ? '原片预览' : '重拍成片预览'}
          className="aspect-video max-h-[55dvh] w-full rounded-xl bg-black object-contain"
          onLoadedMetadata={(e) => {
            e.currentTarget.currentTime = Math.min(position.current.time, e.currentTarget.duration)
            if (position.current.play) void e.currentTarget.play().catch(() => {})
          }}
        />
      ) : (
        <div
          role="status"
          className="flex aspect-video max-h-[55dvh] items-center justify-center gap-2 rounded-xl bg-black text-soft"
        >
          {!readError &&
            !error &&
            (!task || imageToolTaskActive(task) || task.status === 'succeeded') && (
              <Spinner aria-hidden />
            )}
          {readError || error
            ? '暂时无法预览'
            : task?.status === 'succeeded'
              ? '正在合成成片'
              : task
                ? imageToolStatus[task.status]
                : '读取任务中'}
        </div>
      )}
      <FormError>
        {saveError ||
          readError ||
          error ||
          (task?.errorCode ? apiErrorMessage(task.errorCode) : '')}
      </FormError>
      <div className="flex flex-wrap justify-end gap-2">
        {task?.status === 'uncertain' && !readError && (
          <Button
            variant="secondary"
            disabled={taskQuery.isFetching}
            onClick={() => void taskQuery.refetch()}
          >
            核对任务
          </Button>
        )}
        {!!readError && (
          <Button
            variant="secondary"
            onClick={() => {
              void taskQuery.refetch()
              if (metadata) void inputQuery.refetch()
            }}
          >
            重新读取
          </Button>
        )}
        {error && (
          <Button variant="secondary" onClick={() => retry((n) => n + 1)}>
            重新合成
          </Button>
        )}
        <Button
          variant="secondary"
          disabled={saving || !writable || !source}
          onClick={() => {
            if (inputQuery.data) onEdit(inputQuery.data)
          }}
        >
          重新编辑
        </Button>
        {url && writable && !saved && (
          <Button variant="secondary" disabled={saving} onClick={() => void save()}>
            {saving ? '保存中…' : '保存到素材库'}
          </Button>
        )}
        {saved && (
          <Link to="/assets" search={{ scopeId, kind: 'video' }} className="flex items-center px-2">
            已保存 · 查看素材
          </Link>
        )}
        {url && (
          <ButtonLink href={url} download={'OpenGenCanvas-retake-' + job + '.mp4'}>
            <Download className="size-3.5" />
            下载成片
          </ButtonLink>
        )}
      </div>
    </MediaToolDialog>
  )
}
