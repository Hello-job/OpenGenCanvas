import { GenerationCredits } from '@/components/credits/generation-credits'
import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { useEffect, useRef, useState } from 'react'
import { useBlocker } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { Download } from 'lucide-react'
import { Button, ButtonLink } from '@opengencanvas/ui/components/ui/beui/button/base'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
} from '@opengencanvas/ui/components/ui/beui/select'
import { MediaToolDialog } from '@/components/platform/media-tool-dialog'
import { uploadVideoReference } from '@/lib/video-tool/services/video-tool'
import type { VideoAsset } from '@/types/video-tool'
import { upscaleIssue, type UpscaleResolution } from '@/lib/video-tool/upscale-size'
import { UpscalePlayer } from './upscale-player'

const methods = { neural: '神经网络超分', lanczos: '快速放大' } as const
type Method = keyof typeof methods
type Output = {
  url: string
  file: Blob
  id: string
  resolution: UpscaleResolution
  method: Method
}

export function UpscaleVideoDialog({
  source,
  scopeId,
  userId,
  writable,
  onReplace,
}: {
  source: VideoAsset
  scopeId: string
  userId: string
  writable: boolean
  onReplace: () => void
}) {
  const [resolution, setResolution] = useState<UpscaleResolution>('2K')
  const [method, setMethod] = useState<Method>('neural')
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [output, setOutput] = useState<Output>()
  const [outputPixels, setOutputPixels] = useState<{ width: number; height: number }>()
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [downloaded, setDownloaded] = useState(false)
  const [dimensions, setDimensions] = useState<{ width: number; height: number }>()
  const [mediaError, setMediaError] = useState(false)
  const [reduceMotion, setReduceMotion] = useState(true)
  const controller = useRef<AbortController | null>(null)
  const saveLock = useRef(false)
  const mounted = useRef(false)
  const client = useQueryClient()
  const busy = progress !== null || saving
  const unsaved = !!output && !saved && !downloaded
  const sizeIssue = dimensions ? upscaleIssue(dimensions.width, dimensions.height, resolution) : ''
  const matches = output?.resolution === resolution && output.method === method
  useEffect(() => {
    mounted.current = true
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => setReduceMotion(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => {
      mounted.current = false
      controller.current?.abort()
      mq.removeEventListener('change', sync)
    }
  }, [])
  useEffect(
    () => () => {
      if (output) URL.revokeObjectURL(output.url)
    },
    [output],
  )
  useBlocker({
    shouldBlockFn: () => !!controller.current || saveLock.current,
    enableBeforeUnload: busy || unsaved,
  })
  function replace() {
    if (!busy) onReplace()
  }
  async function run() {
    if (
      sizeIssue ||
      !dimensions ||
      !writable ||
      busy ||
      controller.current ||
      saveLock.current ||
      matches
    )
      return
    const op = new AbortController()
    controller.current = op
    setProgress(0)
    setError('')
    try {
      const { upscaleVideo } = await import('@/lib/video-tool/upscale')
      op.signal.throwIfAborted()
      const file = await upscaleVideo(
        { ...source, ...dimensions },
        resolution,
        op.signal,
        (pct) => {
          if (!op.signal.aborted) setProgress(Math.min(99, Math.max(0, Math.round(pct))))
        },
        method,
      )
      op.signal.throwIfAborted()
      setOutputPixels(undefined)
      setOutput({
        url: URL.createObjectURL(file),
        file,
        id: crypto.randomUUID(),
        resolution,
        method,
      })
      setSaved(false)
      setDownloaded(false)
    } catch (e) {
      if (!op.signal.aborted) setError(e instanceof Error ? e.message : '视频超清处理失败')
    } finally {
      controller.current = null
      if (mounted.current) setProgress(null)
    }
  }
  async function save() {
    if (!output || !writable || saveLock.current || controller.current) return
    saveLock.current = true
    setSaving(true)
    setError('')
    try {
      await uploadVideoReference(scopeId, output.id, output.file)
      if (mounted.current) setSaved(true)
      void client.invalidateQueries({ queryKey: ['video-tool-library', userId, scopeId] })
      void client.invalidateQueries({ queryKey: ['media-library', userId, scopeId, 'video'] })
    } catch (e) {
      if (mounted.current) setError(e instanceof Error ? e.message : '成片保存失败')
    } finally {
      saveLock.current = false
      if (mounted.current) setSaving(false)
    }
  }
  return (
    <MediaToolDialog
      className="sm:gap-[22px] sm:p-[23px]"
      title="智能超清"
      busy={busy}
      close={() => void replace()}
    >
      {output ? (
        <UpscalePlayer
          key={output.id}
          source={source}
          output={output.url}
          onDimensions={setOutputPixels}
        />
      ) : (
        <video
          src={source.url}
          aria-label="原片预览"
          muted
          loop
          autoPlay={!reduceMotion}
          controls={reduceMotion}
          playsInline
          preload="auto"
          onLoadedMetadata={(e) => {
            const { videoWidth: width, videoHeight: height } = e.currentTarget
            setDimensions({ width, height })
            if (upscaleIssue(width, height, '2K') && !upscaleIssue(width, height, '4K'))
              setResolution('4K')
          }}
          onLoadedData={() => setMediaError(false)}
          onError={() => setMediaError(true)}
          className="h-[min(46dvh,360px)] w-full rounded-xl bg-black object-contain"
        />
      )}
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-3">
        <Button
          size="sm"
          variant="ghost"
          className="mr-auto"
          disabled={busy}
          onClick={() => void replace()}
        >
          更换素材
        </Button>
        <Select
          value={method}
          onValueChange={(v) => {
            if (v === 'neural' || v === 'lanczos') setMethod(v)
          }}
          disabled={!writable || busy}
        >
          <SelectTrigger aria-label="超清算法" className="h-9 w-auto border-0 bg-transparent">
            <span>{methods[method]}</span>
          </SelectTrigger>
          <SelectContent className="z-[60]">
            {(Object.keys(methods) as Method[]).map((m) => (
              <SelectItem key={m} value={m} label={methods[m]}>
                {methods[m]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={resolution}
          onValueChange={(v) => {
            if (v === '2K' || v === '4K') setResolution(v)
          }}
          disabled={!writable || busy}
        >
          <SelectTrigger aria-label="目标清晰度" className="h-9 w-auto border-0 bg-transparent">
            <span>放大至 {resolution}</span>
          </SelectTrigger>
          <SelectContent className="z-[60]">
            {(['2K', '4K'] as const).map((r) => (
              <SelectItem
                key={r}
                value={r}
                label={'放大至 ' + r}
                disabled={!!dimensions && !!upscaleIssue(dimensions.width, dimensions.height, r)}
              >
                放大至 {r}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <GenerationCredits amount="0" />
        <Button
          className="h-9 min-w-20"
          variant="generate"
          disabled={!writable || busy || matches || mediaError || !!sizeIssue || !dimensions}
          onClick={() => void run()}
        >
          {progress !== null ? (
            <>
              <Spinner aria-hidden />
              {progress}%
            </>
          ) : (
            '生成'
          )}
        </Button>
      </div>
      {progress !== null && (
        <div className="flex items-center gap-2">
          <progress
            aria-label="超清处理进度"
            value={progress}
            max={100}
            className="h-1 min-w-0 flex-1 accent-foreground"
          />
          <Button variant="ghost" size="sm" onClick={() => controller.current?.abort()}>
            取消处理
          </Button>
        </div>
      )}
      {output && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <span className="mr-auto text-muted-foreground">
            {output.resolution}
            {outputPixels && ' · ' + outputPixels.width + ' × ' + outputPixels.height}
          </span>
          <Button
            variant="secondary"
            size="sm"
            disabled={!writable || busy || saved}
            onClick={() => void save()}
          >
            {saved ? '已保存' : saving ? '保存中…' : '保存到素材库'}
          </Button>
          <ButtonLink
            href={output.url}
            download={'OpenGenCanvas-' + output.resolution + '-' + source.id + '.mp4'}
            size="sm"
            onClick={() => setDownloaded(true)}
          >
            <Download className="size-3.5" />
            下载视频
          </ButtonLink>
        </div>
      )}
      <FormError>{error || sizeIssue || (mediaError ? '原片无法播放，请更换素材' : '')}</FormError>
    </MediaToolDialog>
  )
}
