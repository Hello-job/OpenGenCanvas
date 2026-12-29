import type { components } from '@opengencanvas/contracts'
import { accountRequest } from '@opengencanvas/client/services/api/auth'

type Schemas = components['schemas']
export type Settings = Schemas['CommerceSettings']
export type PaymentInput = Schemas['CommerceInput']
export type PaymentOrder = Schemas['CommerceOrder']
export type Report = Schemas['CommerceReport']
const admin = 'admin/credits/commerce'
const shop = (scope: string) => 'scopes/' + encodeURIComponent(scope) + '/commerce'
const root = (scope?: string) => (scope ? shop(scope) : admin)
export const commerce = {
  settings: () => accountRequest<Settings>(admin),
  save: (v: PaymentInput) => accountRequest<Settings>(admin, v, 'PUT'),
  codes: (offset: number, batch: string, status: string) =>
    accountRequest<Schemas['CommerceCode'][]>(
      admin + '/codes?' + new URLSearchParams({ offset: String(offset), batch, status }),
    ),
  batches: (offset: number) =>
    accountRequest<Schemas['CommerceBatch'][]>(admin + '/batches?offset=' + offset),
  disableBatch: (id: string) => accountRequest(admin + '/batches/' + id + '/disable', {}),
  close: (id: string, scope?: string) =>
    accountRequest(root(scope) + '/orders/' + id + '/close', {}),
  history: (id: string) =>
    accountRequest<Schemas['CommerceEvent'][]>(admin + '/orders/' + id + '/history'),
  recover: (id: string, v: Schemas['CommerceRecovery']) =>
    accountRequest(admin + '/orders/' + id + '/recover', v),
  note: (id: string, v: Schemas['CommerceNote']) =>
    accountRequest(admin + '/reports/' + id + '/notes', v),
  export: (kind: 'orders' | 'reports' | 'differences' | 'refunds', filter: string) =>
    accountRequest<string>(admin + '/export?' + new URLSearchParams({ kind, filter })),
  issue: (v: Schemas['CommerceIssue']) => accountRequest<string[]>(admin + '/codes', v),
  disable: (id: string) => accountRequest(admin + '/codes/' + id + '/disable', {}),
  reports: (offset: number) => accountRequest<Report[]>(admin + '/reports?offset=' + offset),
  reconcile: (day: string) => accountRequest(admin + '/reports', { day }),
  refund: (id: string, v: Schemas['CommerceRefund']) =>
    accountRequest(admin + '/orders/' + id + '/refund', v),
  shop: (scope: string) => accountRequest<Schemas['CommerceShop']>(shop(scope)),
  checkin: () => accountRequest('credits/checkin', {}),
  redeem: (scope: string, code: string) =>
    accountRequest<{ creditsMinor: string; available: string; replayed: boolean }>(
      shop(scope) + '/redeem?receipt=1',
      { code },
    ),
  orders: (offset: number, filter: string, scope?: string) =>
    accountRequest<PaymentOrder[]>(
      root(scope) + '/orders?offset=' + offset + '&filter=' + encodeURIComponent(filter),
    ),
  create: (scope: string, v: Schemas['CommerceOrderInput']) =>
    accountRequest<PaymentOrder>(shop(scope) + '/orders', v),
  checkout: (scope: string, id: string) =>
    accountRequest<Schemas['CommerceCheckout']>(shop(scope) + '/orders/' + id + '/checkout', {}),
  query: (id: string, scope?: string) =>
    accountRequest(root(scope) + '/orders/' + id + '/query', {}),
}
export const paymentLabels: Record<string, string> = {
  wechat: '微信支付',
  alipay: '支付宝',
  pending: '待支付',
  paid: '已到账',
  received: '已收款待入账',
  credited: '积分到账',
  refund_requested: '已申请退款',
  refund_retry: '原单恢复',
  refund_succeeded: '退款成功',
  refund_failed: '退款失败',
  missing: '另一方缺记录',
  amount: '金额不符',
  trade: '交易号不符',
  duplicate: '重复记录',
  refunding: '退款核对中',
  refunded: '已退款',
  closed: '已关闭',
  matched: '一致',
  different: '有差异',
  unavailable: '账单待核对',
}
export const yuan = (fen: number) => '¥' + (fen / 100).toFixed(2)
