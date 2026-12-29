import { imageGeneratorMessages } from '@/i18n/messages/image-generator'
import {
  dedicatedImageTools,
  resizeParameter,
  targetParameters,
  targetLabel,
  resolveTargets,
} from '@/lib/image-tool/dedicated-tools'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useBlocker } from '@tanstack/react-router'
import { getImageTemplates } from '../services/image-creations'
import { getImageToolModels } from '@/lib/image-tool/services/image-tool'
import { getEcommerceConfiguration } from '@opengencanvas/client/services/api/ecommerce'
import { planProductSet } from '@/lib/product-set/services/product-set'
import { combineEstimates } from '@/services/api/media-estimates'
import { estimateCredits } from '@opengencanvas/client/services/api/credits'
import { deferredQuoteLabel } from '@opengencanvas/client/lib/credits/execution'
import { useImageToolReferences } from '@/lib/media/hooks/use-image-tool-references'
import { useImageToolSubmission } from '@/lib/image-tool'
import { useImageCreationDraft } from './use-image-creation-draft'
import { useImageStyles } from '@/lib/image-tool/hooks/use-image-styles'
import {
  templatePrefix,
  templateValues,
  templateVariableIssue,
} from '@opengencanvas/client/lib/image-creations/templates'
import {
  productToolDefaults,
  closestProductRatio,
  productSelectionFromTask,
} from '@opengencanvas/client/lib/product-set/tools'
import {
  ecommerceSettings,
  ecommerceConfigurationIssue,
} from '@opengencanvas/client/lib/product-set/configuration'
import { imageToolIssue } from '@/lib/image-tool/generation'
import {
  imageStyleIssue,
  imageStylePromptLength,
  imageToolUserPrompt,
} from '@/lib/image-tool/styles'
import {
  selectModel,
  type GenerationSettings,
  type ModelTemplate,
} from '@opengencanvas/client/lib/models/parameters'
import { formatCredits } from '@opengencanvas/client/lib/credits/amount'
import type {
  ImageCreation,
  ImageCreationVersion,
  ImageTemplate,
} from '@opengencanvas/client/types/image-creations'
import type { ImageToolInput, ImageToolReuse } from '@opengencanvas/client/types/image-tool'
import type { ImageAsset } from '@opengencanvas/client/types/image-generation'

import { selectShotTypes } from '@opengencanvas/client/lib/product-set/options'

export const freeImageTemplate: ImageTemplate = {
  id: 'free',
  name: imageGeneratorMessages.freeCreation,
  category: 'photography',
  revision: 'free-v1',
  prompt: '',
  previewUrl: '',
}
const emptyInput = (scopeId: string): ImageToolInput => ({
  scopeId,
  requestId: '',
  modelId: '',
  templateRevision: '',
  parameters: {},
  prompt: '',
  count: 1,
  inputAssetIds: [],
  creation: {
    id: crypto.randomUUID(),
    revision: 0,
    templateId: 'free',
    templateRevision: 'free-v1',
  },
})
const settingsFor = (input: ImageToolInput): GenerationSettings => ({
  modelId: input.modelId,
  templateRevision: input.templateRevision,
  parameters: input.parameters as GenerationSettings['parameters'],
  drafts: {},
})

export function useImageCreationEditor(
  userId: string,
  scopeId: string,
  writable: boolean,
  initialTemplate: string | undefined,
  draftContext = initialTemplate ? `tool:${initialTemplate}` : 'new',
  importingReference = false,
  studioProduct?: { id: string; asset?: ImageAsset; brief: string },
) {
  const remakeWorkspace = initialTemplate === 'image-remake' || initialTemplate === 'image-makeover'
  const adaptation = initialTemplate === 'image-translate' || initialTemplate === 'image-resize'
  const dedicated = dedicatedImageTools.some((t) => t.id === initialTemplate)
  const catalog = useQuery({
    queryKey: ['image-tool-models'],
    queryFn: ({ signal }) => getImageToolModels(signal),
    retry: false,
  })
  const templates = useQuery({
    queryKey: ['image-templates', userId],
    refetchInterval: 30000,
    queryFn: ({ signal }) => getImageTemplates(signal),
    retry: false,
  })
  const config = useQuery({
    queryKey: ['ecommerce-tool-models', userId],
    queryFn: ({ signal }) => getEcommerceConfiguration(signal),
    retry: false,
    refetchInterval: 30000,
  })
  const styles = useImageStyles()
  const [raw, setRaw] = useState<ImageToolInput>(() => emptyInput(scopeId))
  const [creationId, setCreationId] = useState<string>()
  const [versionId, setVersionId] = useState<string>()
  const [selected, setSelected] = useState<number>()
  const template =
    templates.data?.templates.find((item) => item.id === raw.creation?.templateId) ??
    (raw.creation?.templateId === 'free' ? freeImageTemplate : undefined)
  const tool = raw.productSet ? (raw.productSet.tool ?? 'product-set') : undefined
  const configuration = config.data?.tools.find((item) => item.tool === tool)
  const models = useMemo(
    () =>
      catalog.data?.models.filter(
        (item) =>
          item.kind === 'image' &&
          item.canGenerate &&
          item.maxVideos === 0 &&
          (!adaptation ||
            ((item.maxImages ?? 0) >= 1 &&
              (item.minImages ?? 0) <= 1 &&
              (initialTemplate !== 'image-resize' || !!resizeParameter(item, 1, 1)))) &&
          (!remakeWorkspace || ((item.maxImages ?? 0) >= 2 && (item.minImages ?? 0) <= 4)),
      ) ?? [],
    [catalog.data, remakeWorkspace, adaptation, initialTemplate],
  )
  const model =
    models.find((item) => item.id === raw.modelId) ??
    (configuration?.model?.id === raw.modelId ? configuration.model : undefined)
  const limit = Math.min(
    template?.maxReferences
      ? template.maxReferences - (tool === 'hot-seller-replicate' ? 1 : 0)
      : 4,
    tool === 'product-retouch' || tool === 'product-recolor'
      ? 1
      : Math.min(
          tool === 'detail-page' || tool === 'hot-seller-replicate' ? 3 : 4,
          Math.max(0, (model?.maxImages ?? 0) - (tool === 'hot-seller-replicate' ? 1 : 0)),
        ),
  )
  const references = useImageToolReferences(
    scopeId,
    remakeWorkspace ? Math.max(0, limit - 1) : limit,
  )
  const styleReference = useImageToolReferences(scopeId, 1)
  const submission = useImageToolSubmission(
    userId,
    scopeId,
    tool ?? false,
    dedicated || studioProduct || draftContext.startsWith('replica:') ? draftContext : undefined,
  )
  const sourceImage =
    tool === 'hot-seller-replicate' || remakeWorkspace
      ? styleReference.assets[0]
      : tool === 'product-retouch' ||
          tool === 'product-recolor' ||
          initialTemplate === 'image-translate'
        ? references.assets[0]
        : undefined
  const inferredRemakeSource = useRef('')
  useEffect(() => {
    if (!sourceImage || !model) {
      if (!sourceImage) inferredRemakeSource.current = ''
      return
    }
    if (remakeWorkspace) {
      const key = model.id + ':' + sourceImage.id
      if (inferredRemakeSource.current === key) return
      inferredRemakeSource.current = key
    }
    const field = model.fields.find((item) => item.kind === 'choices' && item.visual === 'ratio')
    if (!field || field.kind !== 'choices') return
    const value = closestProductRatio(field.options, sourceImage.width, sourceImage.height)
    if (value !== undefined)
      setRaw((previous) => ({
        ...previous,
        parameters: { ...previous.parameters, [field.key]: value },
      }))
  }, [sourceImage, model, remakeWorkspace])

  const input = useMemo(
    () => ({
      ...raw,
      creation:
        remakeWorkspace && raw.creation
          ? {
              ...raw.creation,
              remakeReference: styleReference.assets[0]
                ? {
                    assetId: styleReference.assets[0].id,
                    preset:
                      raw.creation.remakeReference?.assetId === styleReference.assets[0].id
                        ? raw.creation.remakeReference.preset
                        : undefined,
                  }
                : undefined,
            }
          : studioProduct && raw.creation
            ? { ...raw.creation, studioProjectId: studioProduct.id }
            : raw.creation,
      productSet:
        raw.productSet && tool === 'hot-seller-replicate'
          ? { ...raw.productSet, referenceAssetId: styleReference.assets[0]?.id }
          : raw.productSet,
      inputAssetIds: [
        ...(remakeWorkspace ? styleReference.assets : []),
        ...references.assets,
        ...(tool === 'hot-seller-replicate' ? styleReference.assets : []),
      ].map((asset) => asset.id),
    }),
    [raw, references.assets, styleReference.assets, tool, remakeWorkspace, studioProduct],
  )
  const targets = input.creation?.targets
  function restore(value: ImageToolInput, assets: ImageAsset[]) {
    const referenceId = remakeWorkspace
      ? value.creation?.remakeReference?.assetId
      : value.productSet?.referenceAssetId
    if (remakeWorkspace && referenceId && value.parameters.ratio !== undefined)
      inferredRemakeSource.current = value.modelId + ':' + referenceId
    references.replace(assets.filter((asset) => asset.id !== referenceId))
    styleReference.replace(assets.filter((asset) => asset.id === referenceId))
    setRaw(value)
    setCreationId(value.creation?.revision ? value.creation.id : undefined)
    setVersionId(value.creation?.baseVersionId)
    setSelected(value.creation?.slots?.length === 1 ? value.creation.slots[0] : undefined)
  }
  const draft = useImageCreationDraft(scopeId, draftContext, input, writable, (value) => {
    if (value.data) restore(value.data, value.references)
    else if (studioProduct) {
      references.replace(studioProduct.asset ? [studioProduct.asset] : [])
      setRaw((current) => ({ ...current, prompt: studioProduct.brief }))
    }
  })
  const [initialized, setInitialized] = useState(false)
  const appliedReceipt = useRef<string | undefined>(undefined)
  useEffect(() => {
    const batch = submission.result
    if (
      !draft.ready ||
      !batch?.creationId ||
      !batch.versionId ||
      batch.creationId !== raw.creation?.id ||
      batch.versionId === appliedReceipt.current
    )
      return
    appliedReceipt.current = batch.versionId
    if (batch.creationRevision !== undefined && batch.creationRevision < raw.creation.revision)
      return
    setCreationId(batch.creationId)
    setVersionId(batch.versionId)
    setRaw((current) => ({
      ...current,
      creation: current.creation
        ? {
            ...current.creation,
            revision: batch.creationRevision ?? current.creation.revision + 1,
            baseVersionId: batch.versionId,
          }
        : undefined,
    }))
  }, [submission.result, raw.creation?.id, raw.creation?.revision, draft.ready])
  const [settled, setSettled] = useState(input)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(input), 400)
    return () => clearTimeout(timer)
  }, [input])
  const plan = useQuery({
    queryKey: ['image-creation-plan', settled.productSet, settled.prompt],
    queryFn: ({ signal }) =>
      planProductSet({ productSet: settled.productSet!, prompt: settled.prompt }, signal),
    enabled:
      !!settled.productSet &&
      (settled.productSet.mode !== 'types' || !!settled.productSet.shotTypes?.length),
    retry: false,
  })
  const current = JSON.stringify(settled) === JSON.stringify(input)
  const style = styles.data?.styles.find((item) => item.id === raw.style?.id)
  const effectivePrompt = [templatePrefix(template, raw.creation?.values), raw.prompt]
    .filter(Boolean)
    .join('\n')
  const shots = tool
    ? (plan.data?.shots.map((shot) =>
        [templatePrefix(template, raw.creation?.values), shot.prompt].filter(Boolean).join('\n'),
      ) ?? [])
    : adaptation
      ? (targets ?? []).map(
          (t) =>
            effectivePrompt + '\n' + (t.language ? '目标语言：' : '目标尺寸：') + targetLabel(t),
        )
      : Array.from({ length: raw.count }, () => effectivePrompt)
  const longest = shots.reduce((a, b) => (a.length > b.length ? a : b), '')
  const configIssue =
    tool && config.isSuccess
      ? ecommerceConfigurationIssue(configuration, settingsFor(raw), raw.productToolVersion)
      : ''
  const quoteIssue = !template
    ? '原模板不可用，请重新选择模板'
    : template.revision !== raw.creation?.templateRevision
      ? '模板已更新，请重新选择模板'
      : templateVariableIssue(template, raw.creation?.values) ||
        (adaptation && (!targets?.length || targets.length !== raw.count)
          ? '请选择输出目标'
          : '') ||
        (initialTemplate === 'image-resize' && targets?.some((t) => !!t.ratio === !!t.size)
          ? '当前模型不支持该输出画幅'
          : '') ||
        (input.inputAssetIds.length > (template.maxReferences ?? 4)
          ? `此模板最多支持 ${template.maxReferences} 张参考图`
          : '') ||
        (input.inputAssetIds.length < (template.minReferences ?? 0)
          ? '请添加模板所需参考图'
          : '') ||
        (tool
          ? configIssue
          : raw.style && !style
            ? '原风格不可用，请重新选择风格'
            : imageStyleIssue(style, styles.data?.styles)) ||
        (remakeWorkspace && (!references.assets.length || !styleReference.assets.length)
          ? '请添加参考图和主体图片'
          : '') ||
        (new Set(input.inputAssetIds).size !== input.inputAssetIds.length
          ? '参考图与主体图片不能重复'
          : '') ||
        (tool && !references.assets.length ? '请添加商品原图' : '') ||
        (tool === 'hot-seller-replicate' && !styleReference.assets.length
          ? '请添加构图参考图'
          : '') ||
        imageToolIssue(
          model,
          raw.modelId ? settingsFor(raw) : undefined,
          tool ? longest : effectivePrompt,
          input.inputAssetIds.length,
          tool ? longest : imageStylePromptLength(effectivePrompt, style),
          !!tool,
        )
  const issue = quoteIssue || (!tool && !effectivePrompt.trim() ? '请输入提示词' : '')
  const locked =
    !writable ||
    !draft.ready ||
    !initialized ||
    catalog.isError ||
    templates.isError ||
    (tool && config.isError)
  // A failed save pauses writes and generation, but must not freeze local input.
  const generationBlocked = locked || !!draft.error
  const quoteEnabled =
    !generationBlocked && !quoteIssue && current && shots.length > 0 && (!tool || plan.isSuccess)
  const [mediaRequestId, rotateRequest] = useState(() => crypto.randomUUID())
  const quote = useQuery({
    queryKey: ['image-creation-quote', userId, scopeId, settled, shots, mediaRequestId],
    queryFn: async ({ signal }) => {
      const chosen = shots
        .map((prompt, index) => ({ prompt, index }))
        .filter(
          (_, index) =>
            !settled.creation?.slots?.length || settled.creation.slots.includes(index + 1),
        )
      const values = await Promise.all(
        chosen.map(({ prompt, index }) =>
          estimateCredits(
            {
              input: {
                scopeId,
                modelId: settled.modelId,
                templateRevision: settled.templateRevision,
                parameters: targetParameters(
                  settled.parameters,
                  settled.creation?.targets?.[index],
                ),
                prompt,
                inputAssetIds: settled.inputAssetIds,
                ...(tool
                  ? { productTool: tool, productToolVersion: settled.productToolVersion }
                  : {}),
              },
              mediaRequestId,
              batchIndex: index,
              referenceCount: settled.inputAssetIds.length,
            },
            signal,
          ),
        ),
      )
      return {
        ...combineEstimates(values),
        count: values.length,
        imageOutputOnly: values.some((value) => value.imageOutput !== undefined),
      }
    },
    enabled: quoteEnabled,
    retry: false,
  })
  const deferredCost = quoteEnabled ? deferredQuoteLabel(quote.error) : ''
  const estimate = quoteEnabled && quote.data
  const price = estimate
    ? estimate.reserveOnly
      ? `预占 ${formatCredits(estimate.reserve!)} 积分`
      : `${estimate.imageOutputOnly ? '图片输出约 ' : estimate.estimated ? '预估 ' : ''}${formatCredits(estimate.amount)} 积分${estimate.reserve ? ` · 预占 ${formatCredits(estimate.reserve)} 积分` : ''}`
    : deferredCost || (quoteEnabled ? (quote.isError ? '估价失败' : '正在估价…') : '')
  const cost = estimate && estimate.count > 1 ? estimate.count + ' 张合计 ' + price : price
  const busy =
    importingReference || submission.busy || references.uploading || styleReference.uploading
  const canGenerate =
    !generationBlocked &&
    !busy &&
    !issue &&
    current &&
    submission.ready &&
    !submission.pending &&
    !references.failed.length &&
    !styleReference.failed.length &&
    quoteEnabled &&
    (quote.isSuccess || !!deferredCost)
  function patch(value: Partial<ImageToolInput>) {
    setRaw((previous) => ({ ...previous, ...value }))
  }
  const setModel = useCallback((value: ModelTemplate) => {
    const settings = selectModel(undefined, value)
    setRaw((previous) => ({
      ...previous,
      modelId: settings.modelId,
      templateRevision: settings.templateRevision,
      parameters: settings.parameters,
      creation: previous.creation?.targets
        ? { ...previous.creation, targets: resolveTargets(previous.creation.targets, value) }
        : previous.creation,
    }))
  }, [])
  const applyTemplate = useCallback(
    (value: ImageTemplate) => {
      if (submission.pending || busy) return
      const binding = config.data?.tools.find((item) => item.tool === value.productTool)
      const settings = value.productTool
        ? binding?.available
          ? ecommerceSettings(binding)
          : undefined
        : models[0]
          ? selectModel(undefined, models[0])
          : undefined
      setRaw((previous) => ({
        ...previous,
        prompt: previous.prompt || value.defaultPrompt || '',
        modelId: settings?.modelId ?? '',
        templateRevision: settings?.templateRevision ?? '',
        parameters: settings?.parameters ?? {},
        style: value.productTool ? undefined : previous.style,
        productSet:
          value.productTool === 'product-set'
            ? selectShotTypes({
                ...productToolDefaults(value.productTool),
                platform: 'taobao',
                language: 'zh',
              })
            : value.productTool
              ? productToolDefaults(value.productTool)
              : undefined,
        productToolVersion: value.productTool ? binding?.version : undefined,
        count:
          value.productTool === 'product-set'
            ? 1
            : value.productTool === 'detail-page'
              ? 4
              : (value.defaultCount ?? 1),
        creation: {
          ...previous.creation!,
          remakeReference: undefined,
          targets: undefined,
          templateId: value.id,
          templateRevision: value.revision,
          values: templateValues(
            value,
            previous.creation?.templateId === value.id ? previous.creation.values : {},
          ),
          slots: undefined,
        },
      }))
    },
    [submission.pending, busy, config.data, models],
  )
  function loadVersion(creation: ImageCreation, version: ImageCreationVersion) {
    restore(
      {
        ...version.input,
        requestId: '',
        creation: {
          ...version.input.creation,
          id: creation.id,
          revision: creation.revision,
          baseVersionId: version.id,
          templateId: version.template.id,
          templateRevision: version.template.revision,
        },
      },
      version.references,
    )
    setCreationId(creation.id)
    setVersionId(version.id)
  }
  function newCreation(templateId?: string) {
    references.replace(studioProduct?.asset ? [studioProduct.asset] : [])
    styleReference.replace([])
    setRaw({ ...emptyInput(scopeId), prompt: studioProduct?.brief ?? '' })
    setCreationId(undefined)
    setVersionId(undefined)
    setSelected(undefined)
    if (templateId) {
      const next =
        templateId === freeImageTemplate.id
          ? freeImageTemplate
          : templates.data?.templates.find((item) => item.id === templateId)
      if (next) applyTemplate(next)
      else
        setRaw((value) => ({
          ...value,
          creation: { ...value.creation!, templateId, templateRevision: '' },
        }))
    } else if (models[0]) setModel(models[0])
  }
  function generate() {
    if (!canGenerate) return
    rotateRequest(crypto.randomUUID())
    void submission.submit({
      ...input,
      count: shots.length,
      requestId: mediaRequestId,
      productSet:
        plan.data && tool
          ? {
              ...plan.data.selection,
              ...(tool === 'hot-seller-replicate'
                ? { referenceAssetId: styleReference.assets[0].id }
                : {}),
            }
          : undefined,
    })
  }
  function reuseLegacy(value: ImageToolReuse) {
    const product = value.task.productSet
    const source = value.task.imageTemplate
    const templateId = source?.id ?? (product ? (product.tool ?? 'product-set') : 'free')
    const t =
      source ??
      templates.data?.templates.find((item) => item.id === templateId) ??
      freeImageTemplate
    restore(
      {
        scopeId,
        requestId: '',
        count: source?.targets?.length ?? value.count,
        prompt: imageToolUserPrompt(value.task),
        modelId: value.task.modelId,
        templateRevision: value.task.templateRevision,
        parameters: value.task.parameters,
        inputAssetIds: value.task.inputAssetIds,
        style: value.task.style
          ? { id: value.task.style.id, revision: value.task.style.revision }
          : undefined,
        productSet: product ? productSelectionFromTask(value.task) : undefined,
        productToolVersion: product?.configurationVersion,
        creation: {
          id: crypto.randomUUID(),
          revision: 0,
          remakeReference: source?.remakeReference,
          targets: source?.targets,
          templateId: t.id,
          templateRevision: t.revision,
          values: source?.values,
        },
      },
      value.references,
    )
  }
  useEffect(() => {
    if (
      initialized ||
      !draft.ready ||
      !catalog.isSuccess ||
      !templates.isSuccess ||
      !config.isFetched
    )
      return
    setInitialized(true)
    if (
      initialTemplate &&
      raw.creation?.templateId === 'free' &&
      (studioProduct || (!raw.prompt && !references.assets.length))
    ) {
      const value = templates.data?.templates.find((item) => item.id === initialTemplate)
      if (value) applyTemplate(value)
      else
        setRaw((previous) => ({
          ...previous,
          creation: { ...previous.creation!, templateId: initialTemplate, templateRevision: '' },
        }))
    } else if (!raw.modelId && models[0]) setModel(models[0])
  }, [
    initialized,
    draft.ready,
    catalog.isSuccess,
    templates.isSuccess,
    config.isFetched,
    initialTemplate,
    studioProduct,
    raw.creation?.templateId,
    raw.prompt,
    raw.modelId,
    references.assets.length,
    templates.data,
    models,
    applyTemplate,
    setModel,
  ])
  useBlocker({
    shouldBlockFn: () => busy || draft.status === '保存中',
    enableBeforeUnload: busy || draft.dirty,
  })
  return {
    input,
    raw,
    patch,
    model,
    models,
    template,
    templates,
    tool,
    configuration,
    configIssue,
    config,
    settings: settingsFor(raw),
    references,
    styleReference,
    limit: remakeWorkspace ? Math.max(0, limit - 1) : limit,
    submission,
    draft,
    busy,
    initialized,
    locked: !!locked,
    canGenerate,
    issue,
    plan,
    shots,
    cost,
    estimatedCredits: estimate ? formatCredits(estimate.reserve ?? estimate.amount) : '',
    error:
      draft.error ||
      catalog.error?.message ||
      templates.error?.message ||
      (tool ? config.error?.message || plan.error?.message : '') ||
      submission.error ||
      (quoteEnabled && !deferredCost ? quote.error?.message : '') ||
      '',
    creationId,
    versionId,
    selected,
    setSelected,
    applyTemplate,
    setModel,
    loadVersion,
    newCreation,
    generate,
    reuseLegacy,
    styles,
    style,
    setCreationId,
    selectScope: (single: boolean) =>
      patch({ creation: { ...raw.creation!, slots: single && selected ? [selected] : undefined } }),
    setCreationRevision: (revision: number) =>
      setRaw((value) => ({ ...value, creation: { ...value.creation!, revision } })),
    retryRead: catalog.isError
      ? catalog.refetch
      : templates.isError
        ? templates.refetch
        : tool && config.isError
          ? config.refetch
          : tool && plan.isError
            ? plan.refetch
            : quoteEnabled && !deferredCost && quote.isError
              ? quote.refetch
              : undefined,
    reloadConfig: async () => {
      const result = await config.refetch()
      if (!result.isSuccess) return
      const next = result.data?.tools.find((item) => item.tool === tool)
      if (next?.available && next.model) {
        const settings = ecommerceSettings(next, settingsFor(raw))
        patch({
          modelId: settings.modelId,
          templateRevision: settings.templateRevision,
          parameters: settings.parameters,
          productToolVersion: next.version,
        })
      }
    },
  }
}
export type ImageCreationEditor = ReturnType<typeof useImageCreationEditor>
