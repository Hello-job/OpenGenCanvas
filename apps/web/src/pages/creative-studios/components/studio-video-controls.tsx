import { GenerationCredits } from '@/components/credits/generation-credits'
import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { useEffect, useMemo, useState, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowUp } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { ToolModelPicker } from '@opengencanvas/ui/components/platform/tool-model-picker'
import { VideoToolParameters } from '@/components/media/generation/video-parameters'
import { CreationDetail } from '@/components/media/video-creations/creation-detail'
import { getImageToolModels } from '@/lib/image-tool/services/image-tool'
import { videoToolIssue, videoToolReuseSettings } from '@/lib/video-tool/generation'
import {
  supportsVideoWorkflow,
  videoTaskMode,
  videoTaskSettings,
  videoTaskFields,
  sourceVideoIssue,
} from '@/lib/video-tool/workflows'
import { useVideoToolSubmission } from '@/lib/video-tool'
import { useToolGenerationQuote } from '@/hooks/use-tool-generation-quote'
import { selectModel, type GenerationSettings } from '@opengencanvas/client/lib/models/parameters'
import type { ImageAsset } from '@opengencanvas/client/types/image-generation'
import type { VideoAsset, VideoToolReuse, VideoToolTask } from '@/types/video-tool'
import type { ReactNode } from 'react'

export function StudioVideoControls({
  userId,
  scopeId,
  images,
  video,
  prompt,
  writable,
  locked,
  redraw = false,
  onBusy,
  onReuse,
  onPrompt,
  onReference,
  children,
  workbench = false,
  active = true,
  onSettingsDirty,
}: {
  workbench?: boolean
  onSettingsDirty?: (dirty: boolean) => void
  active?: boolean
  userId: string
  scopeId: string
  images: ImageAsset[]
  video?: VideoAsset
  prompt: string
  writable: boolean
  locked: boolean
  redraw?: boolean
  onBusy: (busy: boolean) => void
  onReuse: (value: VideoToolReuse) => void
  onPrompt: (s: string) => void
  onReference: (v: VideoAsset) => void
  children: (submit: ReactNode, params: ReactNode) => ReactNode
}) {
  const catalog = useQuery({
    queryKey: ['video-tool-models'],
    queryFn: ({ signal }) => getImageToolModels(signal),
    enabled: active,
    staleTime: 30000,
    retry: false,
  })
  const models = useMemo(
    () =>
      (catalog.data?.models ?? []).filter(
        (m) =>
          supportsVideoWorkflow(m, redraw ? 'edit' : undefined) &&
          (redraw || !m.minVideos || !!video),
      ),
    [catalog.data, redraw, video],
  )
  const [chosen, setChosen] = useState<GenerationSettings>()
  const draft = useMemo(() => {
    if (chosen) return chosen
    const selected =
      models.find(
        (m) =>
          (m.maxImages ?? 0) >= images.length &&
          (!video || m.maxVideos) &&
          !sourceVideoIssue(m, video, videoTaskMode(m, redraw ? 'edit' : undefined)),
      ) ?? models[0]
    return selected && selectModel(undefined, selected)
  }, [chosen, models, images.length, video, redraw])
  useEffect(() => onSettingsDirty?.(!!chosen), [chosen, onSettingsDirty])
  const model = models.find((m) => m.id === draft?.modelId)
  const videoMode = useMemo(
    () => videoTaskMode(model, redraw ? 'edit' : undefined),
    [model, redraw],
  )
  const submissionMode =
    !redraw && !workbench && images.length && model?.videoTaskModes?.includes('reference')
      ? 'reference'
      : videoMode
  const durationMs = video?.durationMs
  const settings = useMemo(
    () => videoTaskSettings(draft, videoMode, durationMs),
    [draft, videoMode, durationMs],
  )
  const error =
    (new Set(images.map((a) => a.id)).size !== images.length ? '请为不同参考位选择不同图片' : '') ||
    sourceVideoIssue(model, video, videoMode) ||
    videoToolIssue(model, settings, prompt, images.length, video ? 1 : 0) ||
    (redraw && !video ? '请添加参考视频' : '')
  const quoteInput = useMemo(
    () =>
      settings && {
        input: {
          scopeId,
          modelId: settings.modelId,
          templateRevision: settings.templateRevision,
          parameters: settings.parameters,
          prompt,
          inputAssetIds: images.map((i) => i.id),
        },
        referenceCount: images.length,
        inputVideoAssetIds: video ? [video.id] : [],
      },
    [settings, scopeId, images, prompt, video],
  )
  const { quote, cost, estimatedCredits, quoteEnabled, deferredCost } = useToolGenerationQuote(
    userId,
    quoteInput,
    active && writable && !locked && !error,
  )
  const send = useVideoToolSubmission(
    userId,
    scopeId,
    workbench ? 'workbench' : redraw ? 'redraw' : 'marketing',
  )
  const [task, setTask] = useState<VideoToolTask>()
  const trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (send.result) setTask(send.result)
  }, [send.result])
  useEffect(() => {
    onBusy(send.busy)
    return () => onBusy(false)
  }, [send.busy, onBusy])
  const disabled = !active || locked || !writable || send.busy || !!send.pending
  const canSend =
    !disabled && send.ready && quoteEnabled && (quote.isSuccess || !!deferredCost) && !!quoteInput
  const submit = (
    <div className="flex items-center justify-end gap-2">
      <GenerationCredits amount={estimatedCredits} description={cost} />
      <Tooltip content={error || '生成视频'}>
        <Button
          type="button"
          ref={trigger}
          variant="generate"
          aria-label={workbench ? '生成视频' : undefined}
          className={
            workbench
              ? 'size-9 shrink-0 rounded-full p-0'
              : 'h-full min-h-10 min-w-16 rounded-xl px-3 sm:w-24'
          }
          disabled={!canSend}
          onClick={() => {
            if (canSend && quoteInput)
              void send.submit({
                ...quoteInput.input,
                ...(submissionMode ? { videoMode: submissionMode } : {}),
                inputVideoAssetIds: quoteInput.inputVideoAssetIds,
                requestId: crypto.randomUUID(),
              })
          }}
        >
          {workbench ? (
            send.busy ? (
              <Spinner aria-hidden />
            ) : (
              <ArrowUp className="size-3.5" />
            )
          ) : send.busy ? (
            '提交中…'
          ) : redraw ? (
            '开始转绘'
          ) : (
            '生成'
          )}
        </Button>
      </Tooltip>
    </div>
  )
  const params = (
    <>
      {model && (
        <VideoToolParameters
          fields={videoTaskFields(model, videoMode)}
          settings={settings}
          disabled={disabled}
          onChange={(key, v) => {
            if (settings)
              setChosen({ ...settings, parameters: { ...settings.parameters, [key]: v } })
          }}
        />
      )}
      <div className={workbench ? 'order-first w-56 min-w-0' : 'max-w-56 min-w-0 sm:ml-auto'}>
        <ToolModelPicker
          compact={workbench}
          kind="video"
          models={models}
          model={model}
          disabled={disabled || !models.length}
          onSelect={(m) => setChosen(selectModel(settings, m))}
        />
      </div>
    </>
  )
  return (
    <>
      {children(submit, params)}
      <FormError>
        {catalog.error?.message ||
          send.error ||
          (quoteEnabled && !deferredCost ? quote.error?.message : '') ||
          (prompt && (model || redraw) ? error : '')}
      </FormError>
      {catalog.isError && (
        <Button size="sm" onClick={() => void catalog.refetch()}>
          重新读取模型
        </Button>
      )}
      {send.pending && (
        <div className="flex gap-2">
          <Button
            size="sm"
            disabled={send.busy}
            onClick={() => send.pending && void send.reconcile(send.pending)}
          >
            核对任务
          </Button>
          {send.retryable && (
            <Button
              size="sm"
              disabled={send.busy || !writable}
              onClick={() => send.pending && void send.submit(send.pending)}
            >
              重试原请求
            </Button>
          )}
        </div>
      )}
      {active && task && (
        <CreationDetail
          task={task}
          userId={userId}
          scopeId={scopeId}
          writable={writable}
          onClose={() => setTask(undefined)}
          onReturnFocus={() => trigger.current?.focus()}
          model={models.find((m) => m.id === task.modelId)}
          onReference={onReference}
          onUsePrompt={onPrompt}
          onReuse={(v) => {
            setChosen(videoToolReuseSettings(v))
            onReuse(v)
          }}
          reuseDisabled={disabled}
        />
      )}
    </>
  )
}
