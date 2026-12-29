// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CreditExecutions } from '@opengencanvas/ui/components/credits/executions'
import { APIError } from '@opengencanvas/client/services/api/auth'
import {
  listCreditExecutions,
  reconcileCreditExecution,
} from '@opengencanvas/client/services/api/credits'
import type { CreditExecution } from '@opengencanvas/client/types/credits'
import { ConfirmationProvider } from '@opengencanvas/ui/components/ui/confirmation-provider'

vi.mock('@opengencanvas/client/services/api/credits', () => ({
  listCreditExecutions: vi.fn<typeof listCreditExecutions>(),
  reconcileCreditExecution: vi.fn<typeof reconcileCreditExecution>(),
}))
const charge: CreditExecution = {
  id: 'charge',
  businessId: 'media:task',
  parentBusinessId: null,
  scopeId: 'personal:owner',
  actorId: 'owner',
  sourceMemberId: '',
  modelName: 'Image model',
  kind: 'image',
  action: 'generation',
  isBudget: false,
  mode: 'shadow',
  state: 'uncertain',
  pricingStatus: 'quoted',
  pricingReason: '',
  quoteId: 'quote',
  priceRevisionId: 'price',
  amount: '7000',
  consumed: null,
  upstreamState: 'unknown',
  reason: 'post_unknown',
  version: 3,
  createdAt: '2026-11-04T00:00:00Z',
}
const cleanups: Array<() => Promise<void>> = []
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.resetAllMocks()
  sessionStorage.clear()
  vi.mocked(listCreditExecutions).mockResolvedValue({ items: [charge], nextCursor: null })
})
afterEach(async () => {
  for (const close of cleanups.splice(0)) await close()
})
async function fixture(admin: boolean, active = true) {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  let closed = false
  async function render(userId = 'admin', scopeId = charge.scopeId, enabled = active) {
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <ConfirmationProvider>
            <CreditExecutions userId={userId} scopeId={scopeId} admin={admin} active={enabled} />
          </ConfirmationProvider>
        </QueryClientProvider>,
      )
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
  }
  async function close() {
    if (closed) return
    closed = true
    await act(async () => root.unmount())
    client.clear()
    host.remove()
  }
  cleanups.push(close)
  await render()
  return { host, render, close }
}
async function click(text: string) {
  const button = [...document.querySelectorAll('button')].find((item) => item.textContent === text)
  expect(button).toBeDefined()
  await act(async () => button!.click())
}
async function submit() {
  await act(async () => {
    document
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  })
}
it('only reads when active and never exposes another actor/scope cached rows', async () => {
  const view = await fixture(false, false)
  expect(listCreditExecutions).not.toHaveBeenCalled()
  await view.render('owner', charge.scopeId, true)
  await view.render('owner', charge.scopeId, true)
  expect(view.host.textContent).toContain('Image model')
  expect(view.host.textContent).not.toContain('核对执行结果')
  expect([...view.host.querySelectorAll('button')].some((b) => b.textContent === '核对')).toBe(
    false,
  )
  vi.mocked(listCreditExecutions).mockImplementation(() => new Promise(() => {}))
  await view.render('viewer', 'team:other', true)
  expect(view.host.textContent).not.toContain('Image model')
  expect(reconcileCreditExecution).not.toHaveBeenCalled()
})

it('distinguishes trial credits from wallet debits without a billing mode column in admin', async () => {
  vi.mocked(listCreditExecutions).mockResolvedValue({
    items: [
      { ...charge, state: 'settled', consumed: '7000' },
      { ...charge, id: 'debit', mode: 'enforced', state: 'settled', consumed: '5000' },
    ],
    nextCursor: null,
  })

  const view = await fixture(true)
  await view.render()
  const table = view.host.querySelector('table')
  const rows = table?.querySelectorAll('tbody tr')
  expect(table?.textContent).not.toMatch(/模式|影子/)
  expect(rows?.[0]?.textContent).toContain('试算 0.007')
  expect(rows?.[1]?.textContent).toContain('实扣 0.005')
})

it('keeps legacy reconciliation amounts out of the new request', async () => {
  const key = 'opengencanvas:credit-reconcile:admin:charge'
  sessionStorage.setItem(key, JSON.stringify({ requestId: 'old-request', consumed: '1501' }))
  const view = await fixture(true)
  await view.render()
  await click('核对')
  expect(document.body.textContent).toContain('old-request')
  expect(document.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true)
  expect(reconcileCreditExecution).not.toHaveBeenCalled()
  expect(sessionStorage.getItem(key)).toBeTruthy()
})

it('restores unknown reconciliation and retries only the original version and body', async () => {
  vi.mocked(reconcileCreditExecution).mockRejectedValue(new APIError(500, 'unknown_response'))
  const first = await fixture(true)
  await first.render()
  await click('核对')
  const input = document.querySelector('input')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
      input,
      '上游账单已确认',
    )
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await submit()
  const original = vi.mocked(reconcileCreditExecution).mock.calls[0]![1]
  expect(original).toMatchObject({ version: 3, reason: '上游账单已确认', outcome: 'settled' })
  expect(sessionStorage.length).toBe(1)
  await first.close()
  const second = await fixture(true)
  await second.render()
  await click('核对')
  expect(document.querySelector('input')!.matches(':disabled')).toBe(true)
  expect(reconcileCreditExecution).toHaveBeenCalledTimes(1)
  expect(document.querySelector<HTMLButtonElement>('[aria-label="关闭核对"]')?.disabled).toBe(true)
  await click('重试原请求')
  expect(reconcileCreditExecution).toHaveBeenLastCalledWith(charge.id, original)
  expect(reconcileCreditExecution).toHaveBeenCalledTimes(2)
})

it('keeps an unsaved reconciliation open on cancel and discards it only after approval', async () => {
  const view = await fixture(true)
  await view.render()
  await click('核对')
  const input = document.querySelector('input')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
      input,
      '尚未提交的核对依据',
    )
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () =>
    document.querySelector<HTMLButtonElement>('[aria-label="关闭核对"]')!.click(),
  )
  expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain(
    '放弃未保存的核对？',
  )
  await click('取消')
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 300))
  })
  expect(document.querySelector<HTMLInputElement>('input')?.value).toBe('尚未提交的核对依据')
  expect(reconcileCreditExecution).not.toHaveBeenCalled()
  await act(async () =>
    document.querySelector<HTMLButtonElement>('[aria-label="关闭核对"]')!.click(),
  )
  await click('确定')
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 300))
  })
  expect(document.querySelector('form')).toBeNull()
  expect(reconcileCreditExecution).not.toHaveBeenCalled()
})
