import type { components as contract } from '@opengencanvas/contracts'
import { accountRequest } from '@opengencanvas/client/services/api/auth'
import type {
  CreditOverview,
  TestRechargeCatalog,
  RechargeOrder,
  CreditScopePage,
  CreditMutation,
  CreditOperation,
  CreditStatement,
  CreditPriceModel,
  CreditPriceInput,
  CreditPriceSample,
  CreditPricePreview,
  CreditPricePreviewInput,
  CreditSupplierQuote,
  CreditQuoteInput,
  CreditQuote,
  CreditEstimateInput,
  CreditEstimate,
  CreditExecutionPage,
  CreditExecution,
  CreditReviewInput,
  CreditReconcileInput,
} from '@opengencanvas/client/types/credits'
const scopePath = (scopeId: string, admin: boolean) =>
  admin
    ? `admin/credits/scopes/${encodeURIComponent(scopeId)}`
    : `scopes/${encodeURIComponent(scopeId)}`
export const getCredits = (scopeId: string, admin = false, signal?: AbortSignal) =>
  accountRequest<CreditOverview>(
    `${scopePath(scopeId, admin)}${admin ? '' : '/credits'}`,
    undefined,
    'GET',
    { signal },
  )
export const listCreditStatements = (
  scopeId: string,
  offset: number,
  admin = false,
  signal?: AbortSignal,
) =>
  accountRequest<{ items: CreditStatement[] }>(
    `${scopePath(scopeId, admin)}/${admin ? 'statements' : 'credit-statements'}?offset=${offset}`,
    undefined,
    'GET',
    { signal },
  )
export const listCreditScopes = (search: string, offset: number, signal?: AbortSignal) =>
  accountRequest<CreditScopePage>(
    `admin/credits/scopes?${new URLSearchParams({ search, offset: String(offset) })}`,
    undefined,
    'GET',
    { signal },
  )
export const mutateCredits = (scopeId: string, input: CreditMutation, admin = false) =>
  accountRequest<CreditOperation>(
    `${scopePath(scopeId, admin)}/${admin ? 'adjustments' : 'credit-transfers'}`,
    input,
  )
export const listCreditPrices = (signal?: AbortSignal) =>
  accountRequest<{ items: CreditPriceModel[] }>('admin/credits/prices', undefined, 'GET', {
    signal,
  })
export const publishGatewayCreditPrice = (
  modelId: string,
  input: contract['schemas']['GatewayPriceInput'],
) => accountRequest(`admin/credits/prices/${encodeURIComponent(modelId)}/gateway`, input, 'PUT')

export const publishCreditPrice = (modelId: string, input: CreditPriceInput) =>
  accountRequest(`admin/credits/prices/${encodeURIComponent(modelId)}`, input, 'PUT')
export const previewCreditPrice = (modelId: string, input: CreditPricePreviewInput) =>
  accountRequest<CreditPricePreview>(
    `admin/credits/prices/${encodeURIComponent(modelId)}/preview`,
    input,
  )
export const quoteSupplierPrice = (modelId: string, input: CreditPriceSample) =>
  accountRequest<CreditSupplierQuote>(
    `admin/credits/prices/${encodeURIComponent(modelId)}/supplier-quote`,
    input,
  )
export const quoteCredits = (input: CreditQuoteInput) =>
  accountRequest<CreditQuote>('credit-quotes', input)
export const estimateCredits = (input: CreditEstimateInput, signal?: AbortSignal) =>
  accountRequest<CreditEstimate>('credit-estimates', input, 'POST', { signal })

export function listCreditExecutions(
  scopeId: string,
  state: string,
  cursor: string | null,
  admin = false,
  signal?: AbortSignal,
  review?: { minutes: string; owner: string },
) {
  const query = new URLSearchParams()
  if (!admin) query.set('view', 'orders')
  if (admin && review?.minutes) query.set('heldMinutes', review.minutes)
  if (admin && review?.owner) query.set('reviewer', review.owner)
  if (state) query.set('state', state)
  if (cursor) query.set('cursor', cursor)
  return accountRequest<CreditExecutionPage>(
    admin && !scopeId
      ? `admin/credits/executions?${query}`
      : `${scopePath(scopeId, admin)}/${admin ? 'executions' : 'credit-executions'}?${query}`,
    undefined,
    'GET',
    { signal },
  )
}
export const reviewCreditExecution = (id: string, input: CreditReviewInput) =>
  accountRequest<CreditExecution>(
    `admin/credits/executions/${encodeURIComponent(id)}/review`,
    input,
  )
export const reconcileCreditExecution = (id: string, input: CreditReconcileInput) =>
  accountRequest<CreditExecution>(
    `admin/credits/executions/${encodeURIComponent(id)}/reconcile`,
    input,
  )

export const getTestRechargeProduct = (signal?: AbortSignal) =>
  accountRequest<TestRechargeCatalog>('test-recharge-product', undefined, 'GET', { signal })

export const createTestRecharge = (scopeId: string, requestId: string) =>
  accountRequest<RechargeOrder>(`${scopePath(scopeId, false)}/recharge-orders`, { requestId })

export const confirmTestRecharge = (scopeId: string, orderId: string) =>
  accountRequest<RechargeOrder>(
    `${scopePath(scopeId, false)}/recharge-orders/${encodeURIComponent(orderId)}/confirm-test`,
    {},
  )

export const reconcileCreditExecutionBatch = (input: contract['schemas']['CreditReconcileBatch']) =>
  accountRequest<{ items: contract['schemas']['CreditReconcileBatchResult'][] }>(
    'admin/credits/executions/reconcile-batch',
    input,
    'POST',
  )
