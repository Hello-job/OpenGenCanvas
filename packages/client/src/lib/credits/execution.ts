import type { CreditPriceRule, CreditReceipt } from '@opengencanvas/client/types/credits'
import { formatCredits } from '@opengencanvas/client/lib/credits/amount'
import { APIError } from '@opengencanvas/client/services/api/auth'
export const billingModeLabels: Record<CreditReceipt['mode'], string> = {
  shadow: '影子模式',
  enforced: '正式计费',
  legacy_exempt: '历史豁免',
}
export const executionStates: Record<string, string> = {
  reserved: '预占',
  settled: '已结算',
  released: '已释放',
  uncertain: '待核对',
  legacy_exempt: '历史豁免',
}
export const creditPriceUnits: Record<CreditPriceRule['unit'], string> = {
  request: '按次',
  second: '按秒',
  kilochars: '按千字',
  expression: '动态计价',
  token: '按 Token',
}

export function deferredQuoteLabel(error: unknown): string {
  if (!(error instanceof APIError)) return ''
  if (error.code === 'pricing_metered') return '按实际用量'
  return error.code === 'pricing_unavailable' ? '未定价' : ''
}
export const executionActions: Record<string, string> = {
  generation: '生成',
  video_reference: '参考视频生成',
  inference: '推理',
  compaction: '上下文整理',
  memory_extraction: '记忆提取',
  embedding: '向量化',
  voice_clone: '音色克隆',
  expand: '扩图',
  cutout: '抠图',
  layers: '分层',
  'layer-redraw': '图层重绘',
}
export function billingLabel(receipt: CreditReceipt) {
  const label = receiptLabel(receipt)
  return receipt.runLimit ? `${label} · 整轮上限 ${formatCredits(receipt.runLimit)} 积分` : label
}
function receiptLabel(receipt: CreditReceipt) {
  if (receipt.mode === 'legacy_exempt') return '历史豁免'
  if (receipt.payPerUse && receipt.state === 'reserved') return '按实际用量结算'
  if (receipt.state === 'uncertain' && receipt.reason === 'meter_usage_unavailable')
    return '用量待核对'
  if (receipt.state === 'uncertain' && receipt.reason === 'meter_reservation_exceeded')
    return '费用超出预占，待核对'
  if (receipt.state === 'uncertain')
    return receipt.reason === 'upstream_input_billed'
      ? '输入费用待核对'
      : receipt.reason === 'token_usage_unavailable'
        ? 'Token 用量待核对'
        : receipt.reason === 'supplier_bill_unavailable'
          ? '供应商账单待核对'
          : '费用待核对'
  const value =
    receipt.state === 'settled' || receipt.state === 'released' ? receipt.consumed : receipt.amount
  const state = executionStates[receipt.state] ?? receipt.state
  const display =
    value === null
      ? receipt.pricingStatus === 'metered'
        ? '按 Token'
        : '待定价'
      : `${formatCredits(value)} 积分`
  return `${receipt.mode === 'shadow' ? '影子' : ''}${state} · ${display}`
}
