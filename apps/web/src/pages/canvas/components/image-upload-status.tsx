import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { RotateCcw, X } from 'lucide-react'
export function ImageUploadStatus({
  jobs,
  pause,
  retry,
  dismiss,
}: {
  jobs: {
    id: string
    name: string
    status: string
    error?: string
    video: boolean
    progress?: number
    operation: { inserted: boolean }
    replace: (file: File) => void
  }[]
  pause: (id: string) => void
  retry: (id: string) => void
  dismiss: (id: string) => void
}) {
  if (!jobs.length) return null
  return (
    <div
      className="absolute right-3 bottom-24 z-[76] max-h-[40vh] w-72 max-w-[calc(100vw-24px)] overflow-auto rounded-xl border border-line bg-surface p-2 text-sm"
      aria-live="polite"
    >
      {jobs.map((job) => (
        <div key={job.id} className="flex items-center gap-2 p-1">
          <div className="min-w-0 flex-1">
            <p className="truncate">{job.name}</p>
            {job.progress !== undefined && (
              <progress
                className="block w-full"
                max={100}
                value={job.progress}
                aria-label={'上传进度 ' + job.name}
              />
            )}
            <p className={job.error ? 'text-warning' : 'text-soft'}>
              {job.error ??
                (job.status === 'queued'
                  ? '等待上传'
                  : job.progress !== undefined
                    ? '已上传 ' + job.progress + '%'
                    : '正在上传并保存…')}
            </p>
          </div>
          {job.video && job.status === 'uploading' && !job.operation.inserted && (
            <button type="button" onClick={() => pause(job.id)}>
              暂停
            </button>
          )}
          {job.status === 'paused' && (
            <button type="button" onClick={() => retry(job.id)}>
              继续
            </button>
          )}
          {job.status === 'failed' && !job.operation.inserted && (
            <label className="cursor-pointer">
              换文件
              <input
                type="file"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) job.replace(file)
                }}
              />
            </label>
          )}
          {job.status === 'failed' && (
            <IconButton aria-label={`重试上传 ${job.name}`} onClick={() => retry(job.id)}>
              <RotateCcw />
            </IconButton>
          )}
          {job.status !== 'uploading' && (
            <IconButton aria-label={`取消上传 ${job.name}`} onClick={() => dismiss(job.id)}>
              <X />
            </IconButton>
          )}
        </div>
      ))}
    </div>
  )
}
