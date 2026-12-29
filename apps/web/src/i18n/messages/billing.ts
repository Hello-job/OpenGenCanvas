import { formatCredits as credits } from '@opengencanvas/client/lib/credits/amount'
import type { CreditEstimate } from '@opengencanvas/client/types/credits'

export const billing = {
  retryEstimate: '重新估价',
  estimateFailed: '估价失败',
  estimatePending: '正在估价…',
  quoteUnavailable: '暂时无法报价',
  quotePending: '报价中…',
  retryQuote: '重新获取',
  creditAmount: (amount: string) => `${amount} 积分`,
  approximateCredits: (amount: string) => `约 ${amount}`,
  imageTierCost: (tier: string, usage: string) =>
    `分档预估 ${tier} 积分 · 按用量预估 ${usage} 积分`,
  belowOneCredit: '不足 1',
  reservedCredits: (amount: string) => `预占 ${amount}`,
  usage: 'Token 只统计已返回的用量，0 也可能是未返回。按次计费的模型仍可能产生费用。',
  hint: '适用于每条新消息的推理与媒体费用合计。留空时仅按模型和平台规则限制，自动生成的媒体也会单独扣费。',
  mediaPending: '正在核算媒体费用…',
  mediaMissing: '暂时无法估价。',
  mediaSettlement: '按实际用量结算，模拟模式不扣积分。',
  auto: '自动修改画布和生成媒体，生成费用另计。',
  insufficientBalance: '积分不足，请更换模型或补充积分。',
  insufficientLimit: '本轮预算不足，请更换模型或调高上限。',
  wallet: '查看钱包',
  nodeShortfall: '积分不足',
  closeShortfall: '关闭积分不足提示',
  availableCredits: '可用积分',
  generationAmount: (value: string) => `本次生成需要 ${value} 积分`,
  shortfallTitle: '可用积分不足',
  shortfallBelowOne: '差额不足 1 积分',
  shortfallRetry: '请补充积分后重试。',
  available: '可用',
  amountSeparator: '，',
  availableAmount: (value: string) => `可用 ${value} 积分`,
  missingAmount: (value: string) => `还差 ${value} 积分`,
  changeModel: '更换模型',
  adjustLimit: '调整上限',
}
export function describeBudget(q: CreditEstimate, automatic: boolean, canvasText = false) {
  if (q.billingMode === 'shadow')
    return { blocked: false, summary: '仅试算，不扣积分', detail: '当前使用模拟计费。' }
  if (q.minimumBalance !== undefined && !canvasText) {
    const limit = q.runLimit && q.firstCall && BigInt(q.firstCall) > BigInt(q.runLimit)
    const short = q.available !== undefined && BigInt(q.available) < BigInt(q.minimumBalance)
    return {
      blocked: !!limit || short,
      blocker: limit ? 'limit' : short ? 'balance' : undefined,
      summary: limit
        ? billing.insufficientLimit
        : short
          ? billing.shortfallTitle
          : '按实际用量扣费',
      detail: '对话按实际调用结算，图片和视频提交生成时预占积分。',
    }
  }
  const tooSmall = q.firstCall !== undefined && BigInt(q.firstCall) > BigInt(q.amount)
  const short = q.available !== undefined && BigInt(q.available) < BigInt(q.amount)
  const difference = tooSmall
    ? '上限还差 ' +
      credits(String(BigInt(q.firstCall!) - BigInt(q.amount))) +
      ' 积分，请调整整轮上限'
    : short
      ? '余额还差 ' +
        credits(String(BigInt(q.amount) - BigInt(q.available!))) +
        ' 积分，可补足余额或降低整轮上限'
      : ''
  const limit = q.runLimit ? '整轮上限 ' + credits(q.runLimit) + ' 积分' : '未设置整轮上限'
  const summary = tooSmall
    ? '上限不足，首次调用需要 ' + credits(q.firstCall!) + ' 积分'
    : (short ? '余额不足，需' : '将') + '预占 ' + credits(q.amount) + ' 积分'
  return {
    blocked: tooSmall || short,
    blocker: tooSmall ? 'limit' : short ? 'balance' : undefined,
    summary: canvasText ? summary : summary + ' · ' + (automatic ? '媒体自动另计' : '媒体另计'),
    detail: [
      difference,
      q.available !== undefined && '可用 ' + credits(q.available) + ' 积分',
      q.calls && '最多推理 ' + q.calls + ' 次',
      q.budgetCeiling && '推理预算 ' + credits(q.budgetCeiling),
      limit,
      '按实际用量结算，剩余释放',
    ]
      .filter(Boolean)
      .join(' · '),
  }
}
