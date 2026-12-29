// @vitest-environment jsdom
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AccountCreditLink } from '@/components/auth/account-credit-link'
import { getCredits } from '@opengencanvas/client/services/api/credits'
import type { CreditOverview } from '@opengencanvas/client/types/credits'

vi.mock('@opengencanvas/client/services/api/credits', () => ({
  getCredits: vi.fn<typeof getCredits>(),
}))
vi.mock('@opengencanvas/ui/components/ui/beui/tooltip', () => ({
  Tooltip: ({ children }: { children: ReactNode }) => children,
}))
const select = vi.fn<(scopeId: string) => void>()
let root: Root
let host: HTMLDivElement
let client: QueryClient
const result = (scopeId: string): CreditOverview => ({
  scopeId,
  version: 1,
  billingMode: 'shadow',
  canManage: true,
  accounts: [
    { id: 'pool', scopeId, memberId: '', email: '', available: '900000000', reserved: '0' },
    { id: 'own', scopeId, memberId: 'me', email: '', available: '12550001', reserved: '3000000' },
    {
      id: 'other',
      scopeId,
      memberId: 'someone-else',
      email: '',
      available: '400000000',
      reserved: '0',
    },
  ],
})
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.resetAllMocks()
  host = document.createElement('div')
  root = createRoot(host)
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  vi.mocked(getCredits).mockImplementation(async (scopeId) => result(scopeId))
})
afterEach(async () => {
  await act(async () => root.unmount())
  client.clear()
})
async function render(scopeId: string, active = true, userId = 'me') {
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <AccountCreditLink userId={userId} scopeId={scopeId} active={active} onSelect={select} />
      </QueryClientProvider>,
    )
  })
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10))
  })
}
it('only requests on opening and opens credits for the exact current scope', async () => {
  await render('personal:me', false)
  expect(getCredits).not.toHaveBeenCalled()
  await render('personal:me')
  expect(host.textContent).toBe('积分余额900')
  await act(async () => host.querySelector('button')!.click())
  expect(select).toHaveBeenCalledWith('personal:me')
})
it('shows only the actor’s team allocation, never the public pool or another member', async () => {
  await render('team:design')
  expect(host.textContent).toBe('我的团队积分12.550001')
  await act(async () => host.querySelector('button')!.click())
  expect(select).toHaveBeenCalledWith('team:design')
  vi.mocked(getCredits).mockImplementation(() => new Promise(() => {}))
  await render('team:another')
  expect(host.textContent).not.toContain('12.55')
  await render('team:design', true, 'new-actor')
  expect(host.textContent).not.toContain('12.55')
})
it('does not turn missing accounts or permission errors into a zero balance', async () => {
  vi.mocked(getCredits).mockResolvedValue({ ...result('personal:me'), accounts: [] })
  await render('personal:me')
  expect(host.textContent).toBe('积分余额—')
  vi.mocked(getCredits).mockRejectedValue(new Error('没有此空间的操作权限'))
  await render('team:forbidden')
  expect(host.textContent).toBe('我的团队积分—')
})
