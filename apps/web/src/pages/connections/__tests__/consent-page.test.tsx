// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ConnectionConsentPage } from '@/pages/connections/consent-page'
import {
  getConnectionConsent,
  decideConnectionConsent,
} from '@/pages/connections/services/connectors'

vi.mock('@/pages/connections/services/connectors', () => ({
  getConnectionConsent: vi.fn<typeof getConnectionConsent>(),
  decideConnectionConsent: vi.fn<typeof decideConnectionConsent>(),
}))

let host: HTMLDivElement
let root: Root
let client: QueryClient

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.resetAllMocks()
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }))
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  client.clear()
  host.remove()
  vi.unstubAllGlobals()
})

async function render() {
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <ConnectionConsentPage requestId="request" />
      </QueryClientProvider>,
    )
  })
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
}
function button(text: string) {
  return [...host.querySelectorAll('button')].find((node) => node.textContent === text)!
}

it('does not authorize from missing or failed consent data', async () => {
  vi.mocked(getConnectionConsent).mockRejectedValue(new Error('授权已失效'))
  await render()
  expect(button('授权连接').disabled).toBe(true)
  expect(button('拒绝').disabled).toBe(true)
  expect(host.textContent).toContain('授权已失效')
  await act(async () => button('授权连接').click())
  expect(decideConnectionConsent).not.toHaveBeenCalled()
})

it('locks both decisions during submission and shows a failed save without granting access', async () => {
  vi.mocked(getConnectionConsent).mockResolvedValue({
    id: 'request',
    clientName: 'Client',
    redirectUri: 'https://example.test/callback',
    scope: 'agent:read agent:run',
    expiresAt: '2026-11-03T10:00:00Z',
  })
  let reject: (cause: Error) => void = () => {}
  vi.mocked(decideConnectionConsent).mockImplementation(
    () =>
      new Promise((_resolve, fail) => {
        reject = fail
      }),
  )
  await render()
  await act(async () => button('授权连接').click())
  expect(button('拒绝').disabled).toBe(true)
  expect(button('处理中…').disabled).toBe(true)
  await act(async () => button('拒绝').click())
  expect(decideConnectionConsent).toHaveBeenCalledExactlyOnceWith('request', true)
  await act(async () => reject(new Error('保存失败')))
  expect(host.textContent).toContain('保存失败')
  expect(button('授权连接').disabled).toBe(false)
  expect(host.textContent).toContain('读取账号内的画布')
  expect(host.textContent).toContain('修改并保存账号内的画布')
  expect(host.querySelector('[role="combobox"]')).toBeNull()
})

it('discloses only the requested read permissions and sends rejection explicitly', async () => {
  vi.mocked(getConnectionConsent).mockResolvedValue({
    id: 'request',
    clientName: 'Readonly client',
    redirectUri: 'https://example.test/callback',
    scope: 'agent:read',
    expiresAt: '2026-11-13T10:00:00Z',
  })
  vi.mocked(decideConnectionConsent).mockRejectedValue(new Error('网络错误'))
  await render()
  expect(host.querySelectorAll('li')).toHaveLength(2)
  expect(host.textContent).not.toContain('消耗额度')
  expect(host.textContent).not.toContain('修改并保存')
  expect(host.textContent).toContain('Readonly client')
  expect(host.textContent).toContain('https://example.test/callback')
  await act(async () => button('拒绝').click())
  expect(decideConnectionConsent).toHaveBeenCalledExactlyOnceWith('request', false)
  expect(host.querySelector('[role="alert"]')?.textContent).toBe('网络错误')
})
