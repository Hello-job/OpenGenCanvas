import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { downloadBlob } from '@/lib/media/download'
import { useVideoInput } from '@/lib/media/hooks/use-video-input'
import type { VideoAsset } from '@/types/video-tool'
import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useBlocker, Link } from '@tanstack/react-router'
import { RatioSymbol } from '@opengencanvas/ui/components/ui/ratio-symbol'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { CatalogBackLink } from '@/pages/tools/catalog'
import { findVideoWorkflow } from '@opengencanvas/client/lib/tool-catalog'
import { frameRatios, frameSize, type FrameRatio } from '@/lib/video-tool/reframe'
import { uploadVideoReference } from '@/lib/video-tool/services/video-tool'
import { uploadImageToolReference } from '@/lib/image-tool/services/image-tool'
import { VideoInput } from '@/components/media/references/video-input'
import { VideoExamples } from '../inputs/video-examples'
import type { ImageAsset } from '@opengencanvas/client/types/image-generation'
import { cn } from '@opengencanvas/ui/lib/utils'

type Workflow = 'frame' | 'trim' | 'reframe'
const ratioLabels: Record<FrameRatio, string> = {
  '1:1': '方形',
  '3:4': '竖版画幅',
  '4:3': '经典画幅',
  '16:9': '横屏',
  '9:16': '全屏竖版',
  '21:9': '超宽屏',
}
export function VideoExportWorkspace({
  scopeId,
  userId,
  workflow,
  writable,
  onBusyChange,
}: {
  scopeId: string
  userId: string
  workflow: Workflow
  writable: boolean
  onBusyChange: (busy: boolean) => void
}) {
  const client = useQueryClient()
  const [asset, setAsset] = useState<VideoAsset>()
  const [result, setResult] = useState<VideoAsset | ImageAsset>()
  const [ratio, setRatio] = useState<FrameRatio>('9:16')
  const [fill, setFill] = useState(true)
  const [range, setRange] = useState<[number, number]>([0, 0])
  const [busy, setBusy] = useState(false)
  const [display, setDisplay] = useState<'templates' | 'preview' | 'result'>('templates')
  const [error, setError] = useState('')
  const [time, setTime] = useState(0)
  const [retrying, setRetrying] = useState(false)
  const player = useRef<HTMLVideoElement>(null)
  const abort = useRef<AbortController | null>(null)
  const prepared = useRef<{ id: string; file: Blob } | null>(null)
  function replace(v?: VideoAsset) {
    setAsset(v)
    setError('')
    setResult(undefined)
    setTime(0)
    setRetrying(false)
    prepared.current = null
    setRange([0, (v?.durationMs ?? 0) / 1000])
    setDisplay(v ? 'preview' : 'templates')
  }
  const upload = useVideoInput(scopeId, replace)
  const locked = busy || upload.busy || !writable
  useEffect(() => {
    onBusyChange(busy || upload.busy)
    return () => onBusyChange(false)
  }, [busy, upload.busy, onBusyChange])
  useBlocker({
    shouldBlockFn: () => busy || upload.busy,
    enableBeforeUnload: () => busy || upload.busy,
  })
  useEffect(() => () => abort.current?.abort(), [])
  function edit() {
    prepared.current = null
    setRetrying(false)
    setError('')
    setResult(undefined)
  }
  const size = asset ? frameSize(asset.width, asset.height, ratio) : undefined
  const valid =
    !!asset &&
    (workflow !== 'trim' ||
      (Number.isFinite(range[0]) &&
        Number.isFinite(range[1]) &&
        range[0] >= 0 &&
        range[1] > range[0] &&
        range[1] <= (asset.durationMs ?? 0) / 1000))
  async function run() {
    if (!asset || !valid || locked || abort.current) return
    const task = new AbortController()
    abort.current = task
    setBusy(true)
    setError('')
    try {
      if (!prepared.current) {
        let file: Blob
        if (workflow === 'frame') {
          if (!player.current) throw new Error('请先打开原片预览')
          const { captureVideoFrame } = await import('@/lib/media/video/frame-extraction')
          file = (await captureVideoFrame(player.current, 'current', task.signal)).blob
        } else if (workflow === 'trim') {
          const { trimVideo } = await import('@/lib/media/video/trim-export')
          file = await trimVideo({
            src: asset.url,
            range,
            signal: task.signal,
            onProgress: () => {},
          })
        } else {
          const { reframeVideo } = await import('@/lib/video-tool/reframe')
          file = await reframeVideo(asset.url, size!, fill, task.signal)
        }
        prepared.current = { file, id: crypto.randomUUID() }
      }
      const { id, file } = prepared.current
      const saved =
        workflow === 'frame'
          ? await uploadImageToolReference(
              { scopeId, requestId: id },
              new File([file], '视频截帧.png', { type: 'image/png' }),
            )
          : await uploadVideoReference(scopeId, id, file)
      setResult(saved)
      setDisplay('result')
      setRetrying(false)
      void client.invalidateQueries({ queryKey: ['video-tool-library', userId, scopeId] })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '导出失败')
      setRetrying(!!prepared.current)
    } finally {
      abort.current = null
      setBusy(false)
    }
  }
  const title = findVideoWorkflow(workflow)!.name
  return (
    <main className="flex min-h-0 flex-1 flex-col overflow-auto text-sm">
      <header className="flex h-14 shrink-0 items-center gap-3 px-5">
        <CatalogBackLink scopeId={scopeId} fallback="视频" />
        <h1 className="font-semibold">{title}</h1>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-3 pb-3 md:flex-row md:px-5 md:pb-5">
        <aside className="flex shrink-0 flex-col gap-5 rounded-[20px] bg-card p-4 md:w-[min(36vw,25rem)] md:overflow-y-auto">
          <VideoInput
            userId={userId}
            scopeId={scopeId}
            asset={asset}
            onChange={replace}
            upload={upload}
            disabled={locked}
            label="原视频"
          />
          <fieldset disabled={locked || (!asset && workflow !== 'reframe')} className="space-y-4">
            {workflow === 'reframe' && (
              <>
                <legend className="mb-2">选择画面比例</legend>
                <div className="grid grid-cols-2 gap-2">
                  {frameRatios.map((r) => (
                    <Button
                      size="sm"
                      variant="ghost"
                      className={cn(
                        'h-[68px] flex-col items-start justify-center gap-1 rounded-xl border border-transparent bg-tool-fill px-3',
                        ratio === r && 'border-border-strong bg-accent',
                      )}
                      aria-pressed={ratio === r}
                      key={r}
                      onClick={() => {
                        edit()
                        setRatio(r)
                        if (asset) setDisplay('preview')
                      }}
                    >
                      <span className="flex items-center gap-2">
                        <RatioSymbol value={r} />
                        {r}
                      </span>
                      <span className="font-normal text-muted-foreground">{ratioLabels[r]}</span>
                    </Button>
                  ))}
                </div>
                <div className="flex gap-1">
                  {[true, false].map((f) => (
                    <Button
                      key={String(f)}
                      size="sm"
                      variant={fill === f ? 'secondary' : 'ghost'}
                      aria-pressed={fill === f}
                      onClick={() => {
                        edit()
                        setFill(f)
                        if (asset) setDisplay('preview')
                      }}
                    >
                      {f ? '居中裁切' : '完整保留，填黑边'}
                    </Button>
                  ))}
                </div>
              </>
            )}
            {workflow === 'trim' && (
              <div className="flex flex-wrap gap-3">
                {['开始（秒）', '结束（秒）'].map((label, i) => (
                  <label key={label} className="space-x-2">
                    {label}
                    <input
                      type="number"
                      min={0}
                      max={(asset?.durationMs ?? 0) / 1000}
                      step="0.01"
                      value={Number.isNaN(range[i]) ? '' : range[i]}
                      className="h-9 w-20 rounded-lg bg-field px-2"
                      onChange={(e) => {
                        edit()
                        const value = e.currentTarget.valueAsNumber
                        setRange(i === 0 ? [value, range[1]] : [range[0], value])
                        if (player.current && Number.isFinite(value))
                          player.current.currentTime = value
                      }}
                    />
                  </label>
                ))}
              </div>
            )}
            {workflow === 'frame' && (
              <label className="flex items-center gap-2">
                截帧位置
                <input
                  type="range"
                  aria-label="截帧位置"
                  min={0}
                  step={0.01}
                  max={Math.max(0, (asset?.durationMs ?? 0) / 1000 - 0.04)}
                  value={time}
                  disabled={display !== 'preview'}
                  className="min-h-8 min-w-0 flex-1"
                  onChange={(e) => {
                    edit()
                    const t = Number(e.target.value)
                    setTime(t)
                    if (player.current) {
                      player.current.pause()
                      player.current.currentTime = t
                    }
                  }}
                />
                {time.toFixed(2)} s
              </label>
            )}
          </fieldset>
          {retrying && (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => {
                if (prepared.current)
                  downloadBlob(
                    prepared.current.file,
                    title + (workflow === 'frame' ? '.png' : '.mp4'),
                  )
              }}
            >
              下载本地结果
            </Button>
          )}
          {error && <FormError>{error}</FormError>}
          <Button
            variant="primary"
            disabled={
              locked || !valid || (workflow === 'frame' && display !== 'preview' && !retrying)
            }
            className="mt-auto h-[52px] w-full rounded-2xl disabled:bg-tool-fill disabled:text-tool-disabled"
            onClick={() => void run()}
          >
            {busy
              ? '处理中…'
              : retrying
                ? '重试保存'
                : workflow === 'frame'
                  ? '保存当前帧'
                  : '导出视频'}
          </Button>
        </aside>
        <section
          aria-label="视频工作区"
          className="min-h-72 min-w-0 flex-1 overflow-auto rounded-[20px] border border-line p-3"
        >
          <div className="mb-3 flex gap-1">
            {(['templates', 'preview', 'result'] as const).map((v, i) => (
              <Button
                key={v}
                variant={display === v ? 'secondary' : 'ghost'}
                disabled={busy || (v === 'preview' && !asset) || (v === 'result' && !result)}
                onClick={() => setDisplay(v)}
              >
                {['模板', '原片预览', '结果'][i]}
              </Button>
            ))}
          </div>
          {display === 'templates' ? (
            <VideoExamples disabled={locked} onChoose={(ex) => void upload.upload(ex)} />
          ) : display === 'result' && result ? (
            <div className="space-y-3">
              {result.contentType === 'video/mp4' ? (
                // User media keeps its original audio; the asset contract has no caption track.
                // oxlint-disable-next-line jsx-a11y/media-has-caption
                <video
                  controls
                  playsInline
                  src={result.url}
                  aria-label="视频结果"
                  className="mx-auto max-h-[55vh] rounded-2xl"
                />
              ) : (
                <img alt="截帧结果" src={result.url} className="mx-auto max-h-[55vh] rounded-2xl" />
              )}
              <div className="flex flex-wrap justify-center gap-4">
                <a
                  className="inline-flex min-h-9 items-center rounded-lg bg-secondary px-3"
                  download
                  href={result.url + '?download=1'}
                >
                  下载结果
                </a>
                <Link
                  to="/assets"
                  search={{ scopeId, kind: workflow === 'frame' ? 'image' : 'video' }}
                  className="inline-flex min-h-9 items-center"
                >
                  在资产库查看
                </Link>
                <Button variant="ghost" onClick={() => replace()}>
                  再编辑一条
                </Button>
              </div>
            </div>
          ) : (
            asset && (
              <div
                className="mx-auto grid max-h-[62vh] place-items-center overflow-hidden rounded-2xl bg-black"
                style={
                  workflow === 'reframe' && size
                    ? {
                        aspectRatio: size.width + '/' + size.height,
                        maxWidth: `min(100%, ${(62 * size.width) / size.height}vh)`,
                      }
                    : undefined
                }
              >
                {/* User uploads do not supply a separate timed-text track. */}
                {/* oxlint-disable-next-line jsx-a11y/media-has-caption */}
                <video
                  ref={player}
                  key={asset.id}
                  controls
                  playsInline
                  preload="auto"
                  aria-label="原片预览"
                  src={asset.url}
                  className={cn(
                    'block max-h-[62vh] w-full',
                    workflow === 'reframe' && 'size-full',
                    fill ? 'object-cover' : 'object-contain',
                  )}
                  onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
                />
              </div>
            )
          )}
        </section>
      </div>
    </main>
  )
}
