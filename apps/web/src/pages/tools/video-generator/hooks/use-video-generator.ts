import { videoGeneratorMessages } from '@/i18n/messages/video-generator'
import { useToolGenerationQuote } from '@/hooks/use-tool-generation-quote'
import { useVideoInput } from '@/lib/media/hooks/use-video-input'
import { useBlocker } from '@tanstack/react-router'
import {
  supportsVideoWorkflow,
  videoTaskMode,
  videoTaskSettings,
  videoTaskFields,
  sourceVideoIssue,
  videoWorkflowIssue,
  continuationInstruction,
  remakeModes,
  videoEditInstruction,
  type RemakeMode,
  type VideoMark,
} from '@/lib/video-tool/workflows'
import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useImageToolReferences } from '@/lib/media/hooks/use-image-tool-references'
import { useVideoToolSubmission } from '@/lib/video-tool'
import { getImageToolModels } from '@/lib/image-tool/services/image-tool'
import { videoToolIssue, videoToolReuseSettings } from '@/lib/video-tool/generation'
import {
  selectModel,
  type GenerationSettings,
  type ParameterValue,
  type ModelTemplate,
} from '@opengencanvas/client/lib/models/parameters'
import type { VideoAsset, VideoToolReuse } from '@/types/video-tool'
import { uploadDigitalHumanAudio } from '@/services/api/digital-human'
import type { components } from '@opengencanvas/contracts'

export function useVideoGenerator({
  userId,
  scopeId,
  writable,
  onBusyChange,
  workflow,
  initialRemakeMode,
  initialVideo,
  initialPrompt,
}: {
  userId: string
  scopeId: string
  writable: boolean
  initialVideo?: VideoAsset
  initialPrompt?: string
  initialRemakeMode?: RemakeMode['id']
  workflow?: 'edit' | 'remake' | 'extend'
  onBusyChange: (busy: boolean) => void
}) {
  const catalog = useQuery({
    queryKey: ['video-tool-models'],
    queryFn: ({ signal }) => getImageToolModels(signal),
    retry: false,
    staleTime: 30000,
  })
  const models = useMemo(
    () => (catalog.data?.models ?? []).filter((model) => supportsVideoWorkflow(model, workflow)),
    [catalog.data, workflow],
  )
  const [draft, setSettings] = useState<GenerationSettings>()
  const [prompt, setPrompt] = useState(initialPrompt ?? '')
  const entryMode = remakeModes.find((m) => m.id === initialRemakeMode) ?? remakeModes[0]
  const [mode, setMode] = useState<RemakeMode>(entryMode)
  useEffect(() => {
    setMode(entryMode)
  }, [entryMode])
  const [mark, setMark] = useState<VideoMark>()
  const [video, setVideo] = useState<VideoAsset | undefined>(initialVideo)
  const [audio, setAudio] = useState<components['schemas']['AudioAsset']>()
  const [audioBusy, setAudioBusy] = useState(false)
  const [audioError, setAudioError] = useState('')
  function changeVideo(v?: VideoAsset) {
    setVideo(v)
    setMark(undefined)
  }
  const upload = useVideoInput(scopeId, changeVideo)
  useBlocker({
    shouldBlockFn: () => upload.busy || audioBusy,
    enableBeforeUnload: () => upload.busy || audioBusy,
  })
  async function uploadAudio(file: File) {
    if (audioBusy || !writable) return
    setAudioBusy(true)
    setAudioError('')
    try {
      setAudio(await uploadDigitalHumanAudio(scopeId, crypto.randomUUID(), file))
    } catch (error) {
      setAudioError(
        error instanceof Error ? error.message : videoGeneratorMessages.audioUploadFailed,
      )
    } finally {
      setAudioBusy(false)
    }
  }
  const instruction =
    workflow === 'remake'
      ? mode.instruction + '\n'
      : workflow === 'edit' && mark
        ? videoEditInstruction(mark)
        : workflow === 'extend'
          ? continuationInstruction + '\n'
          : ''
  const effectivePrompt = (instruction + prompt.trim()).trim()
  function restorePrompt(value: string) {
    const storedMode =
      workflow === 'remake' && remakeModes.find((m) => value.startsWith(m.instruction))
    const storedMark =
      workflow === 'edit' &&
      /^编辑参考视频。从 ([\d.]+) 秒画面中横向 (\d+)%、纵向 (\d+)% 标记的位置识别并跟踪要修改的对象。\n/.exec(
        value,
      )
    if (storedMode) {
      setMode(storedMode)
      setPrompt(value.slice(storedMode.instruction.length).trimStart())
    } else if (storedMark) {
      setMark({
        time: Number(storedMark[1]),
        x: Number(storedMark[2]),
        y: Number(storedMark[3]),
      })
      setPrompt(value.slice(storedMark[0].length))
    } else
      setPrompt(
        workflow === 'extend' && value.startsWith(continuationInstruction)
          ? value.slice(continuationInstruction.length).trimStart()
          : value,
      )
  }
  const model = models.find((item) => item.id === draft?.modelId)
  const videoMode = useMemo(
    () => videoTaskMode(model, workflow, mode.id),
    [model, workflow, mode.id],
  )
  const durationMs = video?.durationMs
  const settings = useMemo(
    () => videoTaskSettings(draft, videoMode, durationMs),
    [draft, videoMode, durationMs],
  )
  const fields = videoTaskFields(model, videoMode)
  const references = useImageToolReferences(scopeId, Math.min(4, model?.maxImages ?? 0))
  const referenceCount = references.assets.length
  const videoId = video?.id
  const audioId = audio?.id
  const submission = useVideoToolSubmission(userId, scopeId)
  useEffect(() => {
    const first =
      (initialPrompt !== undefined &&
        models.find((m) => m.canGenerate && !m.minImages && !m.minVideos)) ||
      models[0]
    if (first) setSettings((previous) => previous ?? selectModel(undefined, first))
  }, [models, initialPrompt])
  const quoteInput = useMemo(
    () =>
      settings && {
        input: {
          scopeId,
          modelId: settings.modelId,
          templateRevision: settings.templateRevision,
          parameters: settings.parameters,
          prompt: effectivePrompt,
          inputAssetIds: references.assets.map((asset) => asset.id),
          ...(audioId ? { inputAudioAssetIds: [audioId] } : {}),
        },
        referenceCount,
        inputVideoAssetIds: videoId ? [videoId] : [],
      },
    [scopeId, settings, effectivePrompt, referenceCount, references.assets, videoId, audioId],
  )
  const quoteIssue = videoToolIssue(
    model,
    settings,
    effectivePrompt,
    references.assets.length,
    video ? 1 : 0,
    false,
  )
  const workflowIssue = videoWorkflowIssue(
    workflow,
    models.length > 0,
    video,
    references.assets.length,
    mark,
    prompt,
  )
  const audioIssue =
    audio && !model?.supportsAudioReference ? videoGeneratorMessages.audioUnsupported : ''
  const issue =
    workflowIssue ||
    sourceVideoIssue(model, video, videoMode) ||
    quoteIssue ||
    audioIssue ||
    (effectivePrompt ? '' : videoGeneratorMessages.missingPrompt)
  const disabled = !writable || catalog.isPending || catalog.isError
  const { quoteEnabled, quote, deferredCost, cost, estimatedCredits } = useToolGenerationQuote(
    userId,
    quoteInput,
    !disabled && !!model && !workflowIssue && !quoteIssue && !audioIssue,
  )
  const canGenerate =
    !disabled &&
    !issue &&
    submission.ready &&
    !submission.pending &&
    !submission.busy &&
    !upload.busy &&
    !audioBusy &&
    !references.uploading &&
    !references.failed.length &&
    quoteEnabled &&
    (quote.isSuccess || !!deferredCost)
  useEffect(() => {
    onBusyChange(submission.busy || references.uploading || upload.busy || audioBusy)
    return () => onBusyChange(false)
  }, [onBusyChange, submission.busy, references.uploading, upload.busy, audioBusy])
  async function generate() {
    if (!canGenerate || !settings) return
    await submission.submit({
      scopeId,
      requestId: crypto.randomUUID(),
      modelId: settings.modelId,
      templateRevision: settings.templateRevision,
      prompt: effectivePrompt,
      parameters: { ...settings.parameters },
      ...(videoMode ? { videoMode } : {}),
      inputAssetIds: references.assets.map((asset) => asset.id),
      inputVideoAssetIds: video ? [video.id] : [],
      ...(audio ? { inputAudioAssetIds: [audio.id] } : {}),
    })
  }
  function reuse(input: VideoToolReuse) {
    if (!writable || submission.busy || upload.busy || audioBusy || references.uploading)
      throw new Error(videoGeneratorMessages.reuseUnavailable)
    if (input.task.scopeId !== scopeId) throw new Error(videoGeneratorMessages.inputScopeMismatch)
    const restored = videoToolReuseSettings(input)
    references.replace(input.references)
    setSettings(restored)
    changeVideo(input.videoReferences[0])
    setAudio(input.audioReferences?.[0])
    setAudioError('')
    restorePrompt(input.task.prompt)
  }
  function removeAudio() {
    setAudio(undefined)
    setAudioError('')
  }
  function changeParameter(key: string, value: ParameterValue) {
    setSettings((previous) =>
      previous ? { ...previous, parameters: { ...previous.parameters, [key]: value } } : previous,
    )
  }
  function changeModel(next: ModelTemplate) {
    if (audioBusy) return
    setSettings((previous) => selectModel(previous, next))
  }
  function refreshModel() {
    if (model) setSettings((previous) => selectModel(previous, model))
  }
  return {
    catalog,
    models,
    model,
    settings,
    fields,
    changeModel,
    changeParameter,
    refreshModel,
    prompt,
    setPrompt,
    restorePrompt,
    mode,
    setMode,
    mark,
    setMark,
    video,
    changeVideo,
    audio,
    audioBusy,
    audioError,
    removeAudio,
    uploadAudio,
    references,
    upload,
    submission,
    disabled,
    issue,
    canGenerate,
    quoteError: quoteEnabled && !deferredCost ? quote.error?.message : '',
    cost,
    estimatedCredits,
    generate,
    reuse,
  }
}
