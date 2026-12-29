import { GenerationCredits } from '@/components/credits/generation-credits'
import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowUp, ImagePlus, X } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { ToolModelPicker } from '@opengencanvas/ui/components/platform/tool-model-picker'
import { selectModel, type GenerationSettings } from '@opengencanvas/client/lib/models/parameters'
import type { ImageAsset } from '@opengencanvas/client/types/image-generation'
import { VideoToolParameters } from '@/components/media/generation/video-parameters'
import { getImageToolModels, uploadImageToolReference } from '@/lib/image-tool/services/image-tool'
import { videoToolIssue } from '@/lib/video-tool/generation'
import { useToolGenerationQuote } from '@/hooks/use-tool-generation-quote'
import type { VideoAsset, VideoToolInput, VideoToolReuse } from '@/types/video-tool'
import type { MediaTrimRange } from '@/lib/media/trim-range'
import { MediaToolDialog } from '@/components/platform/media-tool-dialog'
import { videoTime } from './retake-dialog'
import { RetakeMarks } from './retake-marks'

export type RetakeReference = { asset: ImageAsset; time?: number }
export function restoreRetakeReferences(reuse: VideoToolReuse) {
  const references: RetakeReference[] = reuse.references.map((asset) => ({ asset }))
  const prompt = reuse.task.prompt.replace(
    /\n参考图 (\d+)：原片 ([\d.]+) 秒的视频帧标注(?:（片段内 [\d.]+ 秒）)?。/g,
    (line, index, seconds) => {
      const ref = references[Number(index) - 1]
      if (!ref) return line
      ref.time = Number(seconds)
      return ''
    },
  )
  return { references, prompt }
}

export function RetakeComposer({
  source,
  clip,
  range,
  scopeId,
  userId,
  writable,
  busy,
  onBusy,
  prompt,
  setPrompt,
  settings,
  setSettings,
  submit,
  ready,
  error,
  back,
  close,
  references,
  setReferences,
}: {
  source: VideoAsset
  clip: VideoAsset
  range: MediaTrimRange
  scopeId: string
  userId: string
  writable: boolean
  busy: boolean
  onBusy: (v: boolean) => void
  prompt: string
  setPrompt: (v: string) => void
  settings?: GenerationSettings
  setSettings: Dispatch<SetStateAction<GenerationSettings | undefined>>
  submit: (input: VideoToolInput) => Promise<unknown>
  ready: boolean
  error: string
  back: () => void
  close: () => void
  references: RetakeReference[]
  setReferences: (value: RetakeReference[]) => void
}) {
  const catalog = useQuery({
    queryKey: ['video-tool-models'],
    queryFn: ({ signal }) => getImageToolModels(signal),
    staleTime: 30000,
    retry: false,
  })
  const models = useMemo(
    () => (catalog.data?.models ?? []).filter((m) => m.supportsVideoRetake && m.canGenerate),
    [catalog.data],
  )
  useEffect(() => {
    if (models[0]) setSettings((v) => v ?? selectModel(undefined, models[0]))
  }, [models, setSettings])
  const model = models.find((m) => m.id === settings?.modelId)
  const limit = Math.min(4, model?.maxImages ?? 1)
  const [drawing, setDrawing] = useState(false)
  const [uploadError, setUploadError] = useState('')
  const lock = useRef(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const [failed, setFailed] = useState<{ file: File; id: string; time?: number }>()
  async function add(file: File, time?: number) {
    if (lock.current) throw new Error('参考图正在上传')
    let issue = ''
    if (!writable || references.length >= limit) issue = '已达到参考图上限'
    if (
      file.size > 30 * 1024 * 1024 ||
      !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)
    )
      issue = '请选择 30 MB 以内的 PNG、JPEG 或 WebP 图片'
    if (issue) {
      setUploadError(issue)
      throw new Error(issue)
    }
    const id = failed?.file === file ? failed.id : crypto.randomUUID()
    lock.current = true
    onBusy(true)
    setUploadError('')
    try {
      const asset = await uploadImageToolReference({ scopeId, requestId: id }, file)
      setReferences([...references, { asset, time }])
      setFailed(undefined)
    } catch (e) {
      setFailed({ file, id, time })
      setUploadError(e instanceof Error ? e.message : '参考图上传失败')
      throw e
    } finally {
      lock.current = false
      onBusy(false)
    }
  }
  const instruction =
    (prompt.trim() || (references.some((r) => r.time !== undefined) ? '按标记修改所选片段' : '')) +
    references
      .map((r, i) =>
        r.time === undefined
          ? ''
          : '\n参考图 ' +
            (i + 1) +
            '：原片 ' +
            r.time.toFixed(2) +
            ' 秒的视频帧标注（片段内 ' +
            (r.time - range[0]).toFixed(2) +
            ' 秒）。',
      )
      .join('')
  const quoteInput = useMemo(
    () =>
      settings
        ? {
            input: {
              scopeId,
              modelId: settings.modelId,
              templateRevision: settings.templateRevision,
              parameters: settings.parameters,
              prompt: instruction,
              inputAssetIds: references.map((r) => r.asset.id),
            },
            referenceCount: references.length,
            inputVideoAssetIds: [clip.id],
          }
        : undefined,
    [scopeId, settings, instruction, references, clip.id],
  )
  const issue = videoToolIssue(model, settings, instruction, references.length, 1)
  const { quote, quoteEnabled, deferredCost, cost, estimatedCredits } = useToolGenerationQuote(
    userId,
    quoteInput,
    writable && !issue,
  )
  const allowed =
    writable &&
    ready &&
    !busy &&
    !failed &&
    !drawing &&
    !!quoteInput &&
    !issue &&
    quoteEnabled &&
    (quote.isSuccess || !!deferredCost)
  return (
    <MediaToolDialog title="视频编辑" busy={busy} close={close}>
      <RetakeMarks
        asset={source}
        range={range}
        disabled={!writable || busy || references.length >= limit}
        onAdd={add}
        onBusyChange={onBusy}
        onDraftChange={setDrawing}
      />
      <div className="rounded-2xl border border-border bg-field p-3">
        <div className="flex flex-wrap items-center gap-2">
          {references.map((r, i) => (
            <div key={r.asset.id} className="flex items-center gap-1 rounded-lg bg-secondary pl-1">
              <img
                src={r.asset.url}
                className="size-8 rounded-md object-cover"
                alt={'参考图 ' + (i + 1)}
              />
              <span>
                {r.time === undefined ? '参考图 ' + (i + 1) : videoTime(r.time) + ' 视频帧标注'}
              </span>
              <IconButton
                aria-label="移除参考图"
                disabled={busy}
                onClick={() => setReferences(references.filter((v) => v !== r))}
              >
                <X />
              </IconButton>
            </div>
          ))}
          <IconButton
            aria-label="上传参考图"
            disabled={!writable || busy || references.length >= limit}
            onClick={() => fileInput.current?.click()}
          >
            <ImagePlus />
          </IconButton>
          <input
            ref={fileInput}
            aria-label="参考图文件"
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) void add(f).catch(() => {})
            }}
          />
        </div>
        <textarea
          aria-label="描述你如何调整视频"
          placeholder="描述你如何调整视频"
          value={prompt}
          disabled={busy || !writable}
          onChange={(e) => setPrompt(e.target.value)}
          className="mt-2 min-h-12 w-full resize-y bg-transparent text-sm outline-none"
        />
        <div className="flex flex-wrap items-center gap-2">
          <ToolModelPicker
            compact
            kind="video"
            model={model}
            models={models}
            disabled={busy || !writable}
            onSelect={(m) => setSettings((prev) => selectModel(prev, m))}
          />
          {model && settings && (
            <VideoToolParameters
              fields={model.fields}
              settings={settings}
              disabled={busy || !writable}
              onChange={(key, value) =>
                setSettings({ ...settings, parameters: { ...settings.parameters, [key]: value } })
              }
            />
          )}
          <div className="ml-auto flex items-center gap-2">
            <GenerationCredits amount={estimatedCredits} description={cost} />
            <IconButton
              aria-label="提交重拍"
              variant="brand"
              className="rounded-full"
              disabled={!allowed}
              onClick={() => {
                if (allowed && quoteInput)
                  void submit({
                    ...quoteInput.input,
                    inputVideoAssetIds: [clip.id],
                    requestId: crypto.randomUUID(),
                    retake: {
                      sourceAssetId: source.id,
                      startMs: Math.round(range[0] * 1000),
                      endMs: Math.round(range[1] * 1000),
                    },
                  })
              }}
            >
              <ArrowUp />
            </IconButton>
          </div>
        </div>
      </div>
      <FormError>
        {error ||
          uploadError ||
          catalog.error?.message ||
          (!catalog.isPending && !models.length
            ? '此空间暂无已启用的局部重拍模型'
            : issue && instruction
              ? issue
              : '') ||
          (quoteEnabled && !deferredCost ? quote.error?.message : '')}
      </FormError>
      <div className="flex justify-between">
        <Button variant="ghost" size="sm" disabled={busy} onClick={back}>
          重新选择片段
        </Button>
        {failed && failed.time === undefined && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void add(failed.file, failed.time).catch(() => {})}
            disabled={busy}
          >
            重试上传
          </Button>
        )}
        {failed && (
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => {
              setFailed(undefined)
              setUploadError('')
            }}
          >
            忽略上传失败
          </Button>
        )}
        {catalog.isError && (
          <Button variant="secondary" size="sm" onClick={() => void catalog.refetch()}>
            重新读取模型
          </Button>
        )}
      </div>
    </MediaToolDialog>
  )
}
