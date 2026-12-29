import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { downloadBlob } from '@/lib/media/download'
import { useEffect, useRef, useState } from 'react'
import { useBlocker } from '@tanstack/react-router'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { getVideoToolInput, uploadVideoReference } from '@/lib/video-tool/services/video-tool'
import type { VideoToolTask, VideoAsset } from '@/types/video-tool'
export function ContinuationExport({
  scopeId,
  task,
  disabled,
}: {
  scopeId: string
  task: VideoToolTask
  disabled: boolean
}) {
  const [saved, setSaved] = useState<VideoAsset>()
  const [busy, setBusy] = useState(false)
  const [retrySave, setRetrySave] = useState(false)
  const [error, setError] = useState('')
  const attempt = useRef<{ file: Blob; id: string } | null>(null)
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])
  useBlocker({ shouldBlockFn: () => busy, enableBeforeUnload: () => busy })
  async function join() {
    if (!task.result || abort.current || disabled) return
    const controller = new AbortController()
    abort.current = controller
    setBusy(true)
    setError('')
    try {
      if (!attempt.current) {
        const input = await getVideoToolInput(scopeId, task.id, controller.signal)
        const original = input.videoReferences[0]
        if (!original) throw new Error('原视频已不可用')
        const { joinContinuation } = await import('@/lib/video-tool/continuation')
        const file = await joinContinuation(original, task.result, controller.signal)
        attempt.current = { file, id: crypto.randomUUID() }
      }
      controller.signal.throwIfAborted()
      const result = await uploadVideoReference(scopeId, attempt.current.id, attempt.current.file)
      setSaved(result)
      attempt.current = null
    } catch (e) {
      setRetrySave(!!attempt.current)
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : '拼接失败')
    } finally {
      abort.current = null
      setBusy(false)
    }
  }
  return (
    <div>
      {saved ? (
        <a
          href={saved.url + '?download=1'}
          download
          className="inline-flex min-h-9 items-center rounded-lg bg-secondary px-3"
        >
          下载完整视频
        </a>
      ) : (
        <Button variant="secondary" disabled={disabled || busy} onClick={() => void join()}>
          {busy ? '正在合成…' : retrySave ? '重试保存' : '合并原片与续片'}
        </Button>
      )}
      {retrySave && !saved && (
        <Button
          disabled={busy}
          variant="ghost"
          onClick={() => {
            if (attempt.current) downloadBlob(attempt.current.file, '完整视频.mp4')
          }}
        >
          下载本地结果
        </Button>
      )}
      {error && <FormError>{error}</FormError>}
    </div>
  )
}
