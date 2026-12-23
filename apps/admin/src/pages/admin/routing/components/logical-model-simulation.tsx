import { ParameterPicker } from '@/pages/admin/metering/components/parameter-picker'
import { useState } from 'react'
import { directory } from '@/pages/admin/billing/services/sales'
import { useMutation, useQuery } from '@tanstack/react-query'
import { formatCredits } from '@openmera/client/lib/credits/amount'
import { holdLabel } from '@/pages/admin/model-management/components/channels/route-health'
import { Input } from '@/components/ui/beui/input'
import { executionActions } from '@openmera/client/lib/credits/execution'
import type { CreditPriceModel } from '@openmera/client/types/credits'
import { PrimaryButton } from '@openmera/ui/components/ui/button'
import { FormError } from '@openmera/ui/components/ui/form-error'
import { FormSelect } from '@/components/ui/form-select'
import { AdminField, AdminNumber } from '@/pages/admin/components/form-fields'
import { EditorBody, EditorDialog, EditorFooter } from '@/pages/admin/components/editor-dialog'
import {
  sampleFields,
  sampleNumber,
} from '@/pages/admin/pricing/components/credit-prices/credit-price-preview'
import { simulateLogicalModel } from '../services/logical-models'
import type { LogicalModel } from '../types'

export function LogicalModelSimulation({
  model,
  prices,
  close,
}: {
  model: LogicalModel
  prices: Map<string, CreditPriceModel>
  close: () => void
}) {
  const actions = prices.get(model.id)?.actions ??
    prices.get(model.routes[0]?.channelModelId)?.actions ?? ['generation']
  const [input, setInput] = useState(() => ({
    chatScope: '',
    reasoningEffort: '',
    groupId: '',
    scopeId: '',
    requestId: model.routingMode === 'request' ? (crypto.randomUUID() as string) : '',
    referenceDurationMs: 0,
    version: model.version,
    action: actions[0],
    images: model.model.minImages ?? 0,
    videos: model.model.minVideos ?? 0,
    parameters: Object.fromEntries(model.model.fields.map((field) => [field.key, field.default])),
  }))
  const groups = useQuery({
    queryKey: ['sales', 'simulation'],
    queryFn: ({ signal }) => directory('', 0, signal),
    retry: false,
  })
  const [quota, setQuota] = useState('')
  const [tokens, setTokens] = useState({ input: '', output: '', cachedInput: '' })
  const [prompt, setPrompt] = useState('')
  const simulation = useMutation({
    mutationFn: async () => {
      const usage = Object.values(tokens).some(Boolean)
        ? {
            input: sampleNumber(tokens.input),
            output: sampleNumber(tokens.output),
            cachedInput: sampleNumber(tokens.cachedInput) ?? undefined,
          }
        : undefined
      return simulateLogicalModel(model.id, {
        ...input,
        videoReverse: input.chatScope === 'reverse',
        nativeVideo: model.model.kind === 'chat' && input.videos > 0,
        quota: quota === '' ? undefined : Number(quota),
        prompt,
        usage,
        referenceDurationMs: input.videos ? input.referenceDurationMs : 0,
      })
    },
    retry: false,
  })
  function change(patch: Partial<typeof input>) {
    simulation.reset()
    setInput({ ...input, ...patch })
  }
  return (
    <EditorDialog
      title={`模拟选路 · ${model.name}`}
      size="md"
      className="h-auto max-h-[90dvh]"
      dirty={false}
      busy={simulation.isPending}
      close={close}
    >
      <form
        className="flex min-h-0 flex-1 flex-col"
        onSubmit={(event) => {
          event.preventDefault()
          if (!simulation.isPending) simulation.mutate()
        }}
      >
        <EditorBody>
          <fieldset className="grid min-w-0 gap-4" disabled={simulation.isPending}>
            <AdminField className="mb-0">
              销售组
              <FormSelect
                aria-label="销售组"
                value={input.groupId || 'base'}
                onValueChange={(groupId) => change({ groupId: groupId === 'base' ? '' : groupId })}
              >
                <option value="base">平台基础价</option>
                {groups.data?.groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </FormSelect>
            </AdminField>
            <FormError>{groups.error?.message}</FormError>
            <AdminField>
              空间 ID
              <Input
                value={input.scopeId}
                maxLength={200}
                onChange={(e) => change({ scopeId: e.target.value })}
              />
            </AdminField>
            {model.routingMode === 'request' && (
              <AdminField className="mb-0">
                报价或请求 ID
                <Input
                  required
                  value={input.requestId}
                  maxLength={180}
                  onChange={(e) => change({ requestId: e.target.value })}
                />
              </AdminField>
            )}
            {model.model.kind === 'chat' && (
              <div className="grid grid-cols-2 gap-3">
                <AdminField>
                  入口
                  <FormSelect
                    aria-label="入口"
                    value={input.chatScope || 'all'}
                    onValueChange={(v) => change({ chatScope: v === 'all' ? '' : v })}
                  >
                    <option value="all">通用</option>
                    <option value="agent">Agent</option>
                    <option value="script">脚本</option>
                    <option value="reverse">视频反推</option>
                  </FormSelect>
                </AdminField>
                <AdminField>
                  推理强度
                  <Input
                    value={input.reasoningEffort}
                    onChange={(e) => change({ reasoningEffort: e.target.value })}
                  />
                </AdminField>
              </div>
            )}
            {actions.length > 1 && (
              <AdminField className="mb-0">
                动作
                <FormSelect
                  value={input.action}
                  aria-label="动作"
                  onValueChange={(action) => change({ action })}
                >
                  {actions.map((action) => (
                    <option key={action} value={action}>
                      {executionActions[action] ?? action}
                    </option>
                  ))}
                </FormSelect>
              </AdminField>
            )}
            <AdminField className="mb-0">
              示例提示词
              <Input
                value={prompt}
                maxLength={10000}
                onChange={(event) => {
                  simulation.reset()
                  setPrompt(event.target.value)
                }}
              />
            </AdminField>
            {model.routes.some((r) =>
              prices
                .get(r.channelModelId)
                ?.price?.rules.some((rule) => rule.settlement === 'new_api_quota'),
            ) && (
              <AdminField>
                模拟网关 quota
                <Input
                  type="number"
                  min={0}
                  step={1}
                  value={quota}
                  onChange={(e) => {
                    simulation.reset()
                    setQuota(e.target.value)
                  }}
                />
              </AdminField>
            )}
            <ParameterPicker
              model={model.model}
              values={input.parameters}
              change={(parameters) => change({ parameters })}
            />
            <div className="grid grid-cols-2 gap-3">
              <AdminField>
                参考图数量
                <AdminNumber
                  min={0}
                  max={100}
                  value={input.images}
                  onChange={(images) => change({ images })}
                />
              </AdminField>
              <AdminField>
                参考视频数量
                <AdminNumber
                  min={0}
                  max={100}
                  value={input.videos}
                  onChange={(videos) => change({ videos })}
                />
              </AdminField>
            </div>
            {input.videos > 0 && (
              <AdminField>
                参考视频总时长（毫秒）
                <AdminNumber
                  min={0}
                  max={10000000}
                  value={input.referenceDurationMs}
                  onChange={(referenceDurationMs) => change({ referenceDurationMs })}
                />
              </AdminField>
            )}
            <details>
              <summary className="cursor-pointer py-2">Token 用量</summary>
              <div className="grid gap-3 sm:grid-cols-3">
                {sampleFields.map(([key, label]) => (
                  <AdminField key={key}>
                    {label}
                    <Input
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={16}
                      value={tokens[key]}
                      onChange={(event) => {
                        simulation.reset()
                        setTokens({ ...tokens, [key]: event.target.value })
                      }}
                    />
                  </AdminField>
                ))}
              </div>
            </details>
          </fieldset>
          <FormError>{simulation.error?.message}</FormError>
          {simulation.data && (
            <ul aria-live="polite" className="divide-y divide-admin-line">
              {[...simulation.data.routes]
                .sort((a, b) => (a.rank || Infinity) - (b.rank || Infinity))
                .map((route) => {
                  const channel = prices.get(route.channelModelId)
                  const preview = route.preview
                  return (
                    <li
                      key={route.channelModelId}
                      className="flex flex-wrap items-center justify-between gap-2 py-3"
                    >
                      <span>
                        {channel
                          ? `${channel.connectionName} · ${channel.model.name}`
                          : route.channelModelId}
                        {route.upstreamModel && ' · ' + route.upstreamModel}
                        {route.videoMode &&
                          (route.videoMode === 'native' ? ' · 原生视频' : ' · 抽帧')}
                      </span>
                      <span className={route.selected ? 'font-semibold' : 'text-muted-foreground'}>
                        {route.selected
                          ? '已选中'
                          : route.eligible
                            ? '候选 ' + route.rank
                            : route.reason || '不可用'}
                      </span>
                      {route.block && <span className="w-full">{holdLabel(route.block)}</span>}
                      {route.previewError && <span className="w-full">{route.previewError}</span>}
                      {preview && (
                        <div className="w-full text-muted-foreground">
                          <div>
                            {executionActions[route.pricingAction] ?? route.pricingAction} ·{' '}
                            {route.priceModelId === model.id ? '统一售价' : '渠道售价'} ·{' '}
                            {preview.reserve && (
                              <>预占上限 {formatCredits(preview.reserve)} 积分 · </>
                            )}
                            {preview.exceedsReserve && <strong>超出上限，需核对 · </strong>}
                            {preview.amount === null
                              ? '按用量结算'
                              : (preview.estimated ? '约 ' : '') +
                                formatCredits(preview.amount) +
                                ' 积分'}
                          </div>
                          <div>
                            预估成本{' '}
                            {preview.supplierEstimate
                              ? preview.supplierEstimate.currency +
                                ' ' +
                                preview.supplierEstimate.amount
                              : '未知'}{' '}
                            · 预计毛利 {preview.margin ? '¥' + preview.margin.profitCny : '未知'}
                            {preview.margin?.percent !== undefined &&
                              ' · 毛利率 ' + preview.margin.percent + '%'}
                          </div>
                        </div>
                      )}
                    </li>
                  )
                })}
            </ul>
          )}
        </EditorBody>
        <EditorFooter>
          <PrimaryButton type="submit" disabled={simulation.isPending}>
            模拟选路
          </PrimaryButton>
        </EditorFooter>
      </form>
    </EditorDialog>
  )
}
