import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { GenerationCredits } from '@/components/credits/generation-credits'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { hashKey, useQuery } from '@tanstack/react-query'
import { ArrowUp } from 'lucide-react'
import {
  imageSizeOptions,
  modelIssues,
  selectModel,
  type GenerationSettings,
  type ParameterValue,
} from '@opengencanvas/client/lib/models/parameters'
import type { ImageAsset } from '@opengencanvas/client/types/image-generation'
import type { ImageToolReuse, ImageToolTask } from '@opengencanvas/client/types/image-tool'
import { ToolModelPicker } from '@opengencanvas/ui/components/platform/tool-model-picker'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { sidebarImageModel } from '@/lib/image-tool/sidebar-model'
import { SidebarImageParameters } from '@/components/media/generation/image-parameters'
import { ChoiceChip } from './drama-options'
import { VideoToolParameters } from '@/components/media/generation/video-parameters'
import { RegenerateRegionEdit } from '@/pages/tools/smart-edit/regenerate-region-edit'
import { CreationDetail } from '@/components/media/image-creations/creation-detail'
import { getImageToolModels } from '@/lib/image-tool/services/image-tool'
import { imageToolIssue, imageToolReuseSettings } from '@/lib/image-tool/generation'
import { useImageToolSubmission } from '@/lib/image-tool'
import { useToolGenerationQuote } from '@/hooks/use-tool-generation-quote'
import { freeImageTemplate } from '@/lib/image-creations'

export function StudioImageControls({
  userId,
  scopeId,
  images,
  prompt,
  locked,
  writable,
  onBusy,
  onReuse,
  onPrompt,
  onReference,
  children,
  workbench = false,
  sidebar = false,
  smartEdit = false,
  restoredEdit,
  onAccepted,
  active = true,
  onSettingsDirty,
}: {
  onAccepted?: (id: string) => void
  restoredEdit?: ImageToolReuse
  smartEdit?: boolean
  sidebar?: boolean
  workbench?: boolean
  onSettingsDirty?: (dirty: boolean) => void
  active?: boolean
  userId: string
  scopeId: string
  images: ImageAsset[]
  prompt: string
  locked: boolean
  writable: boolean
  onBusy: (b: boolean) => void
  onReuse: (v: ImageToolReuse) => void
  onPrompt: (v: string) => void
  onReference: (a: ImageAsset) => void
  children: (
    submit: ReactNode,
    params: ReactNode,
    examples: { modelName?: string; disabled: boolean; applyRatio: () => void },
  ) => ReactNode
}) {
  const catalog = useQuery({
    queryKey: ['image-tool-models'],
    queryFn: ({ signal }) => getImageToolModels(signal),
    enabled: active,
    staleTime: 30000,
    retry: false,
  })
  const models = useMemo(
    () =>
      (catalog.data?.models ?? []).filter(
        (m) => m.kind === 'image' && m.canGenerate && (!smartEdit || (m.maxImages ?? 0) >= 1),
      ),
    [catalog.data, smartEdit],
  )
  const [chosen, setChosen] = useState<GenerationSettings | undefined>(() =>
    restoredEdit ? imageToolReuseSettings(restoredEdit) : undefined,
  )
  const initialModel = sidebar ? sidebarImageModel(models) : models[0]
  const settings = useMemo(
    () => chosen ?? (initialModel ? selectModel(undefined, initialModel) : undefined),
    [chosen, initialModel],
  )
  const model = models.find((m) => m.id === settings?.modelId)
  const defaultCount = smartEdit ? 1 : workbench ? 4 : 1
  const [count, setCount] = useState(restoredEdit?.count ?? defaultCount)
  const settingsKey = hashKey([
    settings?.modelId,
    settings?.templateRevision,
    settings?.parameters,
    count,
  ])
  const [savedSettingsKey, setSavedSettingsKey] = useState(restoredEdit ? settingsKey : undefined)
  const settingsDirty =
    smartEdit && savedSettingsKey !== undefined
      ? savedSettingsKey !== settingsKey
      : !!chosen || count !== defaultCount
  useEffect(() => onSettingsDirty?.(settingsDirty), [settingsDirty, onSettingsDirty])
  const input = useMemo(
    () =>
      settings && {
        scopeId,
        modelId: settings.modelId,
        templateRevision: settings.templateRevision,
        parameters: settings.parameters,
        prompt,
        inputAssetIds: images.map((a) => a.id),
      },
    [scopeId, settings, prompt, images],
  )
  const [mediaRequestId, rotateRequest] = useState(() => crypto.randomUUID())
  const quoteInput = useMemo(
    () => input && { input, mediaRequestId, referenceCount: images.length },
    [input, images.length, mediaRequestId],
  )
  const issue =
    (new Set(images.map((a) => a.id)).size !== images.length ? '请为不同参考位选择不同图片' : '') ||
    imageToolIssue(model, settings, prompt, images.length)
  const send = useImageToolSubmission(
    userId,
    scopeId,
    false,
    smartEdit
      ? 'smart-image-edit'
      : sidebar
        ? 'sidebar-image'
        : workbench
          ? 'workbench-image'
          : 'marketing-image',
  )
  const disabled = !active || locked || !writable || send.busy || !!send.pending
  const { cost, estimatedCredits, quote, quoteEnabled, deferredCost } = useToolGenerationQuote(
    userId,
    quoteInput,
    !issue && !disabled,
    count,
  )
  const canSend = send.ready && quoteEnabled && (quote.isSuccess || !!deferredCost)
  const [task, setTask] = useState<ImageToolTask | undefined>(restoredEdit?.task)
  const trigger = useRef<HTMLButtonElement>(null)
  const openedTask = useRef<string>(undefined)
  useEffect(() => {
    const accepted = send.result?.tasks[0]
    if (accepted && openedTask.current !== accepted.id) {
      openedTask.current = accepted.id
      setTask(accepted)
      if (smartEdit) setSavedSettingsKey(settingsKey)
      onAccepted?.(accepted.id)
    }
  }, [send.result, onAccepted, smartEdit, settingsKey])
  useEffect(() => {
    onBusy(send.busy)
    return () => onBusy(false)
  }, [onBusy, send.busy])
  function submitImages(request: NonNullable<typeof input>, quantity: number) {
    rotateRequest(crypto.randomUUID())
    return send.submit({
      ...request,
      count: quantity,
      requestId: mediaRequestId,
      creation: {
        id: crypto.randomUUID(),
        revision: 0,
        templateId: freeImageTemplate.id,
        templateRevision: freeImageTemplate.revision,
      },
    })
  }
  const submit = (
    <div className="flex items-center justify-end gap-2">
      <GenerationCredits amount={estimatedCredits} description={cost} />
      <Button
        ref={trigger}
        variant="generate"
        disabled={!canSend}
        aria-label={smartEdit ? '应用编辑' : workbench ? '生成图片' : undefined}
        className={
          workbench && !smartEdit
            ? 'size-9 shrink-0 rounded-full p-0'
            : 'h-full min-h-10 min-w-16 rounded-xl px-3 sm:w-24'
        }
        onClick={() => {
          if (input && canSend) void submitImages(input, count)
        }}
      >
        {smartEdit ? (
          send.busy ? (
            '提交中…'
          ) : (
            '应用'
          )
        ) : workbench ? (
          send.busy ? (
            <Spinner aria-hidden />
          ) : (
            <ArrowUp className="size-3.5" />
          )
        ) : send.busy ? (
          '提交中…'
        ) : (
          '生成'
        )}
      </Button>
    </div>
  )
  function updateParameter(key: string, value: ParameterValue) {
    if (settings) setChosen({ ...settings, parameters: { ...settings.parameters, [key]: value } })
  }
  const countPicker = (
    <ChoiceChip
      label="张数"
      value={String(count)}
      values={['1', '2', '3', '4']}
      onChange={(v) => setCount(Number(v))}
      disabled={disabled}
    />
  )
  const results = send.result?.tasks ?? (restoredEdit ? [restoredEdit.task] : [])
  const groupedImageParameters = sidebar || model?.fields.some(imageSizeOptions)
  const params = (
    <>
      {!sidebar && countPicker}
      {groupedImageParameters && model && settings ? (
        <SidebarImageParameters
          model={model}
          settings={settings}
          disabled={disabled}
          onChange={updateParameter}
        />
      ) : (
        model && (
          <VideoToolParameters
            label="图片输出配置"
            settings={settings}
            fields={model.fields}
            disabled={disabled}
            onChange={updateParameter}
          />
        )
      )}
      <div className={workbench ? 'order-first w-56 min-w-0' : 'max-w-56 min-w-0 sm:ml-auto'}>
        <ToolModelPicker
          compact={workbench}
          kind="image"
          models={models}
          model={model}
          disabled={disabled || !models.length}
          onSelect={(m) => setChosen(selectModel(settings, m))}
        />
      </div>
      {sidebar && countPicker}
    </>
  )
  return (
    <>
      {children(submit, params, {
        modelName: model?.name,
        disabled: disabled || !send.ready,
        applyRatio: () => {
          if (!model || !settings || !model.fields.some((field) => field.key === 'ratio')) return
          const preset = { ...settings, parameters: { ...settings.parameters, ratio: '16:9' } }
          if (!modelIssues(model, preset).length) setChosen(preset)
        },
      })}
      <FormError>
        {catalog.error?.message ||
          send.error ||
          (quoteEnabled && !deferredCost ? quote.error?.message : '') ||
          (prompt ? issue : '')}
      </FormError>
      {catalog.isError && <Button onClick={() => void catalog.refetch()}>重新读取模型</Button>}
      {send.pending && (
        <div className="flex gap-2">
          <Button
            disabled={send.busy}
            onClick={() => send.pending && void send.reconcile(send.pending)}
          >
            核对任务
          </Button>
          {send.retryable && (
            <Button
              disabled={!writable || send.busy}
              onClick={() => send.pending && void send.submit(send.pending)}
            >
              重试原请求
            </Button>
          )}
        </div>
      )}
      {results.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {results.map((t, i) => (
            <Button key={t.id} size="sm" variant="ghost" onClick={() => setTask(t)}>
              作品 {i + 1}
            </Button>
          ))}
        </div>
      )}
      {active && task && (
        <CreationDetail
          regionEdit={smartEdit}
          regenerate={
            smartEdit &&
            writable && (
              <RegenerateRegionEdit
                userId={userId}
                scopeId={scopeId}
                taskId={task.id}
                model={models.find((m) => m.id === task.modelId)}
                disabled={disabled || !send.ready}
                onSubmit={(saved) => {
                  const settings = imageToolReuseSettings(saved)
                  setTask(undefined)
                  setChosen(settings)
                  setCount(1)
                  onReuse(saved)
                  void submitImages(
                    {
                      scopeId,
                      modelId: settings.modelId,
                      templateRevision: settings.templateRevision,
                      parameters: settings.parameters,
                      prompt: saved.task.userPrompt ?? saved.task.prompt,
                      inputAssetIds: saved.references.map((asset) => asset.id),
                    },
                    1,
                  )
                }}
              />
            )
          }
          task={task}
          scopeId={scopeId}
          userId={userId}
          writable={writable}
          model={models.find((m) => m.id === task.modelId)}
          onClose={() => setTask(undefined)}
          onReturnFocus={() => trigger.current?.focus()}
          onUsePrompt={onPrompt}
          onReference={onReference}
          reuseDisabled={disabled}
          onReuse={(v) => {
            const s = imageToolReuseSettings(v)
            onReuse(v)
            setChosen(s)
            setCount(v.count)
          }}
        />
      )}
    </>
  )
}
