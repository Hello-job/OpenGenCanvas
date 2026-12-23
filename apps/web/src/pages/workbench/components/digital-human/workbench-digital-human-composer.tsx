import { GenerationCredits } from '@/components/credits/generation-credits'
import { Spinner } from '@openmera/ui/components/ui/spinner'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowUp, AudioLines, FolderOpen, Plus, Upload, Speech } from 'lucide-react'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import { FormError } from '@openmera/ui/components/ui/form-error'
import { Tooltip } from '@openmera/ui/components/ui/beui/tooltip'
import { ToolModelPicker } from '@openmera/ui/components/platform/tool-model-picker'
import {
  modelIssues,
  selectModel,
  type GenerationSettings,
} from '@openmera/client/lib/models/parameters'
import { ImageLibraryDialog } from '@/components/platform/image-library-dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useToolGenerationQuote } from '@/hooks/use-tool-generation-quote'
import { useDigitalHumanMaterials } from '../../hooks/use-digital-human-materials'
import { useDigitalHumanSubmission } from '../../hooks/use-digital-human-submission'
import { VideoToolParameters } from '@/components/media/generation/video-parameters'
import { getDigitalHumanOptions, type DigitalHumanTask } from '@/services/api/digital-human'
import {
  AvatarAudioPlayer,
  AvatarAudioLibrary,
  AvatarCharacters,
  AvatarVoices,
} from './digital-human-sources'
import { DigitalHumanResults } from './digital-human-results'

type Props = {
  userId: string
  scopeId: string
  writable: boolean
  active: boolean
  onBusyChange: (busy: boolean) => void
  onDirtyChange: (dirty: boolean) => void
  modePicker: ReactNode
}
type Dialog = 'characters' | 'images' | 'voices' | 'audios'
export function WorkbenchDigitalHumanComposer({
  userId,
  scopeId,
  writable,
  active,
  onBusyChange,
  onDirtyChange,
  modePicker,
}: Props) {
  const catalog = useQuery({
    queryKey: ['digital-human-options', userId],
    queryFn: ({ signal }) => getDigitalHumanOptions(signal),
    retry: false,
    enabled: active,
    staleTime: 30000,
  })
  const models = catalog.data?.models ?? []
  const [chosen, setChosen] = useState<GenerationSettings>()
  const defaultModel = catalog.data?.models?.[0]
  const settings = useMemo(
    () => chosen ?? (defaultModel && selectModel(undefined, defaultModel)),
    [chosen, defaultModel],
  )
  const model = models.find((m) => m.id === settings?.modelId)
  const voices = catalog.data?.voices ?? []
  const [voiceId, setVoiceId] = useState('')
  const voice = voices.find((v) => v.id === voiceId)
  const [text, setText] = useState('')
  const [motion, setMotion] = useState('')
  const [dialog, setDialog] = useState<Dialog>()
  const [reuseError, setReuseError] = useState('')
  const uploadImage = useRef<HTMLInputElement>(null)
  const uploadAudio = useRef<HTMLInputElement>(null)
  const media = useDigitalHumanMaterials(scopeId)
  const send = useDigitalHumanSubmission(userId, scopeId)
  const busy = media.busy || send.busy
  const dirty = Boolean(
    media.image ||
    media.audio ||
    text ||
    voiceId ||
    motion ||
    chosen ||
    send.pending ||
    media.failed,
  )
  useEffect(() => {
    onBusyChange(busy)
    return () => onBusyChange(false)
  }, [busy, onBusyChange])
  useEffect(() => {
    onDirtyChange(dirty)
    return () => onDirtyChange(false)
  }, [dirty, onDirtyChange])
  const disabled = !active || !writable || busy || !!send.pending
  const modelIssue =
    chosen && !model
      ? '原模型已停用，请重新选择'
      : settings && model && modelIssues(model, settings).length
        ? '模型配置已更新，请重新选择'
        : ''
  const lengthError =
    [...motion].length > 500
      ? '动作描述最多 500 字'
      : !media.audioMode && [...text].length > 10000
        ? '说话内容最多 10000 字'
        : ''
  const issue = !writable
    ? '当前空间只读'
    : modelIssue ||
      (!model?.canGenerate ? '当前未启用可生成的数字人模型' : '') ||
      (!media.image ? '请选择角色' : '') ||
      lengthError ||
      (media.audioMode
        ? !media.audio && '请选择驱动音频'
        : !text.trim()
          ? '请输入说话内容'
          : !!voiceId && !voice && '此音色已不可用，请重新选择') ||
      ''
  const imageId = media.image?.id
  // This model uses a per-request tariff. An empty draft prompt is supported by the quote API.
  const priceInput = useMemo(
    () =>
      settings && imageId
        ? {
            input: {
              scopeId,
              modelId: settings.modelId,
              templateRevision: settings.templateRevision,
              parameters: settings.parameters,
              prompt: '',
              inputAssetIds: [imageId],
            },
            referenceCount: 1,
          }
        : undefined,
    [scopeId, settings, imageId],
  )
  const { quote, quoteEnabled, deferredCost, cost, estimatedCredits } = useToolGenerationQuote(
    userId,
    priceInput,
    active && writable && !media.busy && !modelIssue && !!model?.canGenerate,
  )
  const canSend =
    send.ready &&
    !disabled &&
    !media.failed &&
    !issue &&
    quoteEnabled &&
    (quote.isSuccess || !!deferredCost)
  const close = () => setDialog(undefined)
  function submit() {
    if (!canSend || !media.image || !settings) return
    const speech = media.audioMode
      ? { audioAssetId: media.audio?.id }
      : { text: text.trim(), voice: voice?.id }
    void send.submit({
      scopeId,
      requestId: crypto.randomUUID(),
      modelId: settings.modelId,
      templateRevision: settings.templateRevision,
      parameters: settings.parameters,
      imageAssetId: media.image.id,
      ...speech,
      ...(motion.trim() ? { motion: motion.trim() } : {}),
    })
  }
  async function reuse(task: DigitalHumanTask) {
    if (disabled || task.scopeId !== scopeId) return false
    const imageId = task.inputAssetIds[0]
    const speech = task.digitalHuman
    const parameters: GenerationSettings['parameters'] = {}
    for (const [k, v] of Object.entries(task.parameters)) {
      if (
        typeof v !== 'string' &&
        typeof v !== 'boolean' &&
        !(typeof v === 'number' && Number.isFinite(v))
      ) {
        setReuseError('历史参数格式无效')
        return false
      }
      parameters[k] = v
    }
    if (!imageId || (!speech.audioAssetId && !speech.text)) {
      setReuseError('历史输入不完整')
      return false
    }
    setChosen({
      modelId: task.modelId,
      templateRevision: task.templateRevision,
      parameters,
      drafts: {},
    })
    media.resetError()
    setReuseError('')
    media.setImage({
      id: imageId,
      url: '/api/v1/image-assets/' + encodeURIComponent(imageId),
      name: '角色',
    })
    media.setAudio(
      speech.audioAssetId
        ? {
            id: speech.audioAssetId,
            url: '/api/v1/audio-assets/' + encodeURIComponent(speech.audioAssetId),
            name: '驱动音频',
          }
        : undefined,
    )
    media.setAudioMode(!!speech.audioAssetId)
    setVoiceId(speech.voice ?? '')
    setText(speech.text ?? '')
    setMotion(speech.motion ?? '')
    return true
  }
  return (
    <>
      <div className="flex min-h-[158px] min-w-0 flex-col justify-between gap-4 rounded-3xl border border-line bg-[#1c1c1c] p-4 text-sm focus-within:border-border-strong light:bg-field">
        <div className="flex min-w-0 flex-wrap items-center gap-3 sm:flex-nowrap sm:gap-3">
          <div className="flex shrink-0 gap-6 px-2 py-1.5">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  aria-label="选择角色"
                  variant="secondary"
                  disabled={disabled}
                  className="relative h-16 w-12 -rotate-[7deg] flex-col gap-1 overflow-hidden rounded-sm border border-line bg-foreground/[0.08] p-1 text-soft hover:rotate-0"
                >
                  {media.image ? (
                    <img
                      alt={media.image.name}
                      src={media.image.url}
                      className="absolute inset-0 size-full object-cover"
                    />
                  ) : (
                    <>
                      <Plus className="size-3.5" />
                      角色
                    </>
                  )}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuItem onSelect={() => uploadImage.current?.click()}>
                  <Upload />
                  上传图片
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setDialog('characters')}>
                  <FolderOpen />
                  角色库
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            {!media.audioMode && (
              <Button
                aria-label="选择音色"
                variant="secondary"
                disabled={disabled}
                onClick={() => setDialog('voices')}
                className="h-16 w-12 rotate-[5deg] flex-col gap-1 overflow-hidden rounded-sm border border-line bg-foreground/[0.08] p-1 text-soft hover:rotate-0"
              >
                <AudioLines className="size-3.5" />
                <span className="max-w-full truncate">{voice?.name || '音色'}</span>
              </Button>
            )}
          </div>
          <div className="grid min-w-0 basis-full gap-1 sm:flex-1">
            {media.audioMode && media.audio ? (
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <AvatarAudioPlayer
                  controls
                  aria-label="驱动音频预览"
                  src={media.audio.url}
                  className="h-9 w-full max-w-xs"
                />
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={disabled}
                  onClick={() => media.setAudioMode(false)}
                >
                  改用说话内容
                </Button>
              </div>
            ) : (
              <label className="flex min-w-0 items-start gap-2 leading-6">
                <span className="shrink-0 text-soft">说话内容</span>
                <textarea
                  aria-label="说话内容"
                  placeholder="请输入你希望角色说出的内容"
                  rows={1}
                  disabled={disabled}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  className="[field-sizing:content] max-h-32 min-h-8 min-w-0 flex-1 resize-none overflow-y-auto bg-transparent leading-6 outline-none placeholder:text-muted-foreground"
                />
              </label>
            )}
            <label className="flex min-w-0 items-start gap-2 leading-6">
              <span className="shrink-0 text-soft">动作描述</span>
              <textarea
                rows={1}
                aria-label="动作描述"
                placeholder="（可选）添加动作描述和镜头语言，如镜头推进、对着镜头微笑着说"
                disabled={disabled}
                value={motion}
                onChange={(e) => setMotion(e.target.value)}
                className="[field-sizing:content] max-h-24 min-h-8 min-w-0 flex-1 resize-none overflow-y-auto bg-transparent leading-6 outline-none placeholder:text-muted-foreground"
              />
            </label>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1 sm:gap-2">
          {modePicker}
          <div className="max-w-44 min-w-0">
            <ToolModelPicker
              compact
              kind="video"
              models={models}
              model={model}
              disabled={disabled || !models.length}
              onSelect={(m) => setChosen(selectModel(settings, m))}
            />
          </div>
          {model && settings && (
            <VideoToolParameters
              fields={model.fields}
              settings={settings}
              disabled={disabled}
              label="数字人输出配置"
              onChange={(k, v) =>
                setChosen({ ...settings, parameters: { ...settings.parameters, [k]: v } })
              }
            />
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" disabled={disabled}>
                <AudioLines className="size-3.5" />
                {media.audioMode ? '更换音频' : '上传音频'}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent aria-label="音频来源">
              <DropdownMenuItem onSelect={() => uploadAudio.current?.click()}>
                <Upload />
                本地上传
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setDialog('audios')}>
                <FolderOpen />
                我的素材
              </DropdownMenuItem>
              {media.audio && !media.audioMode && (
                <DropdownMenuItem onSelect={() => media.setAudioMode(true)}>
                  <Speech />
                  使用上次音频
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          <div className="ml-auto flex shrink-0 items-center gap-1">
            <DigitalHumanResults
              userId={userId}
              scopeId={scopeId}
              active={active}
              newTask={send.result}
              canReuse={!disabled}
              onReuse={reuse}
            />
            <GenerationCredits amount={estimatedCredits} description={cost} />
            <Tooltip content={issue || '生成数字人'}>
              <Button
                type="button"
                variant="generate"
                aria-label="生成数字人"
                disabled={!canSend}
                onClick={submit}
                className="size-9 rounded-full p-0"
              >
                {busy ? <Spinner aria-hidden /> : <ArrowUp className="size-3.5" />}
              </Button>
            </Tooltip>
          </div>
        </div>
      </div>
      <FormError>
        {catalog.error?.message ||
          (quoteEnabled && !deferredCost && quote.error?.message) ||
          send.error ||
          media.error ||
          reuseError ||
          modelIssue ||
          lengthError ||
          (catalog.isSuccess && !models.length ? '当前未启用数字人模型' : '') ||
          (!writable ? '当前空间只读' : '')}
      </FormError>
      {quoteEnabled && quote.isError && !deferredCost && (
        <Button size="sm" variant="ghost" onClick={() => void quote.refetch()}>
          重新报价
        </Button>
      )}
      {catalog.isError && (
        <Button size="sm" variant="ghost" onClick={() => void catalog.refetch()}>
          重新读取模型
        </Button>
      )}
      {media.failed && (
        <div className="flex gap-1">
          <Button
            disabled={disabled}
            variant="ghost"
            onClick={() =>
              media.failed && void media.upload(media.failed.upload, media.failed.requestId)
            }
          >
            重试上传
          </Button>
          <Button disabled={disabled} variant="ghost" onClick={media.resetError}>
            取消更换
          </Button>
        </div>
      )}
      {send.pending && (
        <div className="flex gap-1">
          <Button
            size="sm"
            disabled={busy}
            onClick={() => send.pending && void send.check(send.pending)}
          >
            核对任务
          </Button>
          {send.retryable && (
            <Button
              size="sm"
              disabled={busy || !writable}
              onClick={() => send.pending && void send.submit(send.pending)}
            >
              重试原请求
            </Button>
          )}
        </div>
      )}
      <input
        ref={uploadImage}
        hidden
        type="file"
        disabled={disabled}
        aria-label="上传人物图片"
        accept="image/jpeg,image/png,image/webp"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file && !disabled) {
            close()
            void media.upload({ kind: 'image', file })
          }
        }}
      />
      <input
        ref={uploadAudio}
        hidden
        type="file"
        disabled={disabled}
        aria-label="上传驱动音频"
        accept=".mp3,.wav,audio/mpeg,audio/wav"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file && !disabled) void media.upload({ kind: 'audio', file })
        }}
      />
      <AvatarCharacters
        open={active && dialog === 'characters'}
        disabled={disabled}
        selected={media.image?.name}
        onOpenChange={close}
        onPreset={(p) => {
          close()
          void media.upload({ kind: 'preset', ...p })
        }}
        onLibrary={() => setDialog('images')}
      />
      <ImageLibraryDialog
        open={active && dialog === 'images'}
        userId={userId}
        scopeId={scopeId}
        disabled={disabled}
        onOpenChange={close}
        onPick={(a) => media.pickImage(a, '角色')}
      />
      <AvatarVoices
        open={active && dialog === 'voices'}
        disabled={disabled}
        voices={voices}
        value={voiceId}
        onOpenChange={close}
        onSelect={(v) => {
          setVoiceId(v?.id ?? '')
          close()
        }}
      />
      <AvatarAudioLibrary
        open={active && dialog === 'audios'}
        userId={userId}
        scopeId={scopeId}
        disabled={disabled}
        onOpenChange={close}
        onSelect={(asset) => {
          media.pickAudio(asset, '驱动音频')
          close()
        }}
      />
    </>
  )
}
