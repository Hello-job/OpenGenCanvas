import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getEcommerceConfiguration } from '@opengencanvas/client/services/api/ecommerce'
import {
  ecommerceSettings,
  ecommerceConfigurationIssue,
} from '@opengencanvas/client/lib/product-set/configuration'
import { planProductSet } from '@/lib/product-set/services/product-set'
import { estimateCredits } from '@opengencanvas/client/services/api/credits'
import { combineEstimates } from '@/services/api/media-estimates'
import { marketingToolMessages as copy } from '@/i18n/messages/marketing-tools'
import { billing } from '@/i18n/messages/billing'
import {
  productReferenceIds,
  replicaSelection,
  replicaPrompt,
  readReplicaPrompt,
  type ReplicaPreset,
} from '../utils/replica-presets'
import { deferredQuoteLabel } from '@opengencanvas/client/lib/credits/execution'
import { useImageToolReferences } from '@/lib/media/hooks/use-image-tool-references'
import { useImageToolSubmission } from '@/lib/image-tool'
import {
  productToolDefaults,
  closestProductRatio,
  productSelectionFromTask,
  type ProductTool,
} from '@opengencanvas/client/lib/product-set/tools'
import { imageToolIssue, imageToolReuseSettings } from '@/lib/image-tool/generation'
import type { GenerationSettings } from '@opengencanvas/client/lib/models/parameters'
import { formatCredits } from '@opengencanvas/client/lib/credits/amount'
import type { ImageToolReuse, ProductSetSelection } from '@opengencanvas/client/types/image-tool'

export function useProductSet(
  userId: string,
  scopeId: string,
  writable: boolean,
  tool: ProductTool = 'product-set',
  preset?: ReplicaPreset,
) {
  const catalog = useQuery({
    queryKey: ['ecommerce-tool-models', userId],
    queryFn: ({ signal }) => getEcommerceConfiguration(signal),
    retry: false,
    staleTime: 30000,
    refetchInterval: 30000,
  })
  const configuration = catalog.data?.tools.find((item) => item.tool === tool)
  const models = configuration?.model ? [configuration.model] : []
  const [settings, setSettings] = useState<GenerationSettings>()
  const [configurationVersion, setConfigurationVersion] = useState<number>()
  const replica = tool === 'hot-seller-replicate' ? preset : undefined
  const recipe = replica && copy.replicas[replica]
  const [brief, setBrief] = useState('')
  const prompt = replica ? replicaPrompt(replica, brief) : brief
  const [selection, setSelection] = useState<ProductSetSelection>(() =>
    replica ? replicaSelection(replica) : productToolDefaults(tool),
  )
  const [debounced, setDebounced] = useState({ productSet: selection, prompt })
  const model = models.find((item) => item.id === settings?.modelId)
  const referenceLimit =
    tool === 'product-retouch' || tool === 'product-recolor'
      ? 1
      : Math.min(
          tool === 'product-set' ? 4 : 3,
          Math.max(0, (model?.maxImages ?? 0) - (tool === 'hot-seller-replicate' ? 1 : 0)),
        )
  const references = useImageToolReferences(scopeId, referenceLimit)
  const styleReference = useImageToolReferences(scopeId, 1)
  const inputAssetIds = productReferenceIds(
    references.assets,
    tool === 'hot-seller-replicate' ? styleReference.assets[0] : undefined,
  )
  const submission = useImageToolSubmission(
    userId,
    scopeId,
    tool,
    replica ? 'marketing:' + replica : undefined,
  )
  const [mediaRequestId, rotateRequest] = useState(() => crypto.randomUUID())
  useEffect(() => {
    if (configuration?.available && configuration.model) {
      setSettings((previous) => previous ?? ecommerceSettings(configuration))
      setConfigurationVersion((previous) => previous ?? configuration.version)
    }
  }, [configuration])
  const sourceImage =
    tool === 'hot-seller-replicate'
      ? styleReference.assets[0]
      : tool === 'product-retouch' || tool === 'product-recolor'
        ? references.assets[0]
        : undefined
  useEffect(() => {
    if (!sourceImage || !model) return
    const field = model.fields.find((item) => item.kind === 'choices' && item.visual === 'ratio')
    if (!field || field.kind !== 'choices') return
    const value = closestProductRatio(field.options, sourceImage.width, sourceImage.height)
    if (value !== undefined)
      setSettings((previous) =>
        previous
          ? { ...previous, parameters: { ...previous.parameters, [field.key]: value } }
          : previous,
      )
  }, [sourceImage, model])
  useEffect(() => {
    const timer = setTimeout(() => setDebounced({ productSet: selection, prompt }), 350)
    return () => clearTimeout(timer)
  }, [selection, prompt])
  const plan = useQuery({
    queryKey: ['product-set-plan', userId, scopeId, debounced],
    enabled: writable && !!configuration?.available,
    queryFn: ({ signal }) => planProductSet(debounced, signal),
    retry: false,
    staleTime: 30000,
  })
  const current = debounced.productSet === selection && debounced.prompt === prompt
  const longestPrompt =
    plan.data?.shots.reduce(
      (longest, shot) => (shot.prompt.length > longest.length ? shot.prompt : longest),
      '',
    ) ?? ''
  const configurationIssue =
    catalog.isPending || catalog.isError
      ? ''
      : ecommerceConfigurationIssue(configuration, settings, configurationVersion)
  const issue =
    configurationIssue ||
    (tool === 'hot-seller-replicate' &&
    styleReference.assets.some((style) => references.assets.some((asset) => asset.id === style.id))
      ? (recipe?.duplicate ?? '商品图与爆款参考图不能相同')
      : tool === 'hot-seller-replicate' && !styleReference.assets.length
        ? (recipe?.missing ?? '请添加爆款参考图')
        : references.assets.length === 0
          ? '请添加商品原图'
          : imageToolIssue(
              model,
              settings,
              longestPrompt,
              references.assets.length +
                (tool === 'hot-seller-replicate' ? styleReference.assets.length : 0),
            ))
  const disabled = !writable || catalog.isPending || catalog.isError || !configuration?.available
  const quoteReady =
    !disabled &&
    !issue &&
    current &&
    !!settings &&
    plan.isSuccess &&
    !!plan.data.shots.length &&
    !references.uploading &&
    !styleReference.uploading &&
    !references.failed.length &&
    !styleReference.failed.length
  const quote = useQuery({
    queryKey: [
      'product-set-estimate',
      mediaRequestId,
      userId,
      scopeId,
      settings,
      plan.data,
      configurationVersion,
      inputAssetIds,
    ],
    queryFn: async ({ signal }) => {
      const quotes = await Promise.all(
        plan.data!.shots.map((shot, batchIndex) =>
          estimateCredits(
            {
              mediaRequestId,
              batchIndex,
              referenceCount: inputAssetIds.length,
              input: {
                productTool: tool,
                productToolVersion: configurationVersion,
                scopeId,
                modelId: settings!.modelId,
                templateRevision: settings!.templateRevision,
                prompt: shot.prompt,
                parameters: settings!.parameters,
                inputAssetIds,
              },
            },
            signal,
          ),
        ),
      )
      return combineEstimates(quotes)
    },
    enabled: quoteReady,
    retry: false,
    staleTime: 30000,
  })
  const deferredCost = quoteReady ? deferredQuoteLabel(quote.error) : ''
  const estimate = quoteReady ? quote.data : undefined
  const estimatedCredits = estimate ? formatCredits(estimate.reserve ?? estimate.amount) : ''
  const canGenerate =
    quoteReady &&
    submission.ready &&
    !submission.pending &&
    !submission.busy &&
    (quote.isSuccess || !!deferredCost)
  function adoptPrompt(value: string) {
    setBrief(replica ? readReplicaPrompt(replica, value) : value)
  }
  function reuse(input: ImageToolReuse) {
    if (!writable || submission.busy || references.uploading || styleReference.uploading)
      throw new Error('当前暂时无法复用设置')
    if (
      input.task.scopeId !== scopeId ||
      !input.task.productSet ||
      (input.task.productSet.tool ?? 'product-set') !== tool
    )
      throw new Error('作品所属工具或空间不一致')
    const restored = imageToolReuseSettings(input)
    const snapshot = input.task.productSet
    const productRefs = input.references.filter((asset) => asset.id !== snapshot.referenceAssetId)
    const styleRefs = input.references.filter((asset) => asset.id === snapshot.referenceAssetId)
    if (tool === 'hot-seller-replicate' && styleRefs.length !== 1)
      throw new Error('爆款参考图不完整')
    references.replace(productRefs)
    styleReference.replace(styleRefs)
    setSettings(restored)
    setConfigurationVersion(snapshot.configurationVersion ?? 0)
    adoptPrompt(input.task.userPrompt ?? '')
    const restoredSelection = productSelectionFromTask(input.task)
    delete restoredSelection.referenceAssetId
    setSelection(restoredSelection)
  }
  function generate() {
    if (!canGenerate || !settings || !plan.data) return
    rotateRequest(crypto.randomUUID())
    void submission.submit({
      productToolVersion: configurationVersion,
      scopeId,
      requestId: mediaRequestId,
      count: plan.data.shots.length,
      modelId: settings.modelId,
      templateRevision: settings.templateRevision,
      prompt: prompt.trim(),
      parameters: { ...settings.parameters },
      inputAssetIds,
      productSet: {
        ...plan.data.selection,
        ...(tool === 'hot-seller-replicate'
          ? { referenceAssetId: styleReference.assets[0].id }
          : {}),
      },
    })
  }
  return {
    tool,
    referenceLimit,
    styleReference,
    models,
    model,
    settings,
    setSettings,
    replica,
    recipe,
    prompt: brief,
    setPrompt: setBrief,
    adoptPrompt,
    selection,
    setSelection,
    references,
    submission,
    plan,
    issue,
    disabled,
    estimatedCredits,
    estimateDescription:
      estimate?.reserve || estimate?.reserveOnly
        ? copy.reserve(estimatedCredits)
        : estimate?.estimated
          ? copy.estimate(estimatedCredits)
          : undefined,
    configurationIssue,
    deferredCost: deferredCost || (quoteReady && quote.isPending ? billing.estimatePending : ''),
    retryEstimate:
      quoteReady && quote.isError && !deferredCost ? () => void quote.refetch() : undefined,
    canGenerate,
    generate,
    reuse,
    busy: submission.busy || references.uploading || styleReference.uploading,
    error:
      catalog.error?.message ||
      plan.error?.message ||
      submission.error ||
      (quoteReady && !deferredCost ? quote.error?.message : '') ||
      '',
    reload: async () => {
      if (plan.isError) void plan.refetch()
      const result = await catalog.refetch()
      const next = result.data?.tools.find((item) => item.tool === tool)
      if (!result.isError && next?.available && next.model) {
        setSettings((previous) => ecommerceSettings(next, previous))
        setConfigurationVersion(next.version)
      }
    },
  }
}
