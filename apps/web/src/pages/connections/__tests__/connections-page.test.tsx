// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ConnectionsPage } from '@/pages/connections/connections-page'
import { ToastProvider } from '@opengencanvas/ui/components/ui/toast-provider'
import {
  listAgentConnections,
  allowAccountConnection,
  type revokeAgentConnection,
  type AgentConnection,
} from '@/pages/connections/services/connectors'

vi.mock('@/layouts/auth-layout', () => ({
  AuthLayout: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}))
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a href="/account">{children}</a>,
  useBlocker: vi.fn<() => void>(),
}))
vi.mock('@/pages/connections/services/connectors', () => ({
  listAgentConnections: vi.fn<typeof listAgentConnections>(),
  allowAccountConnection: vi.fn<typeof allowAccountConnection>(),
  revokeAgentConnection: vi.fn<typeof revokeAgentConnection>(),
}))

let host: HTMLDivElement
let root: Root
let client: QueryClient
const connection: AgentConnection = {
  id: 'connection',
  clientName: 'Codex',
  canvasId: null,
  scope: 'agent:read agent:run',
  automaticExecution: true,
  accountAccess: false,
  createdAt: '2026-11-03T10:00:00Z',
  expiresAt: '2026-12-03T10:00:00Z',
  revokedAt: null,
}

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
  vi.mocked(listAgentConnections).mockResolvedValue({
    connections: [connection],
    mcpUrl: 'http://localhost:3030/api/v1/mcp',
  })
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
        <ToastProvider modalErrors>
          <ConnectionsPage />
        </ToastProvider>
      </QueryClientProvider>,
    )
  })
  await settle()
}
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
}
function upgradeButton() {
  return host.querySelector<HTMLButtonElement>('[aria-label="授权 Codex 访问账号画布"]')!
}

it('updates the saved scope only after an explicit successful account authorization', async () => {
  let resolve: () => void = () => {}
  vi.mocked(allowAccountConnection).mockImplementation(
    () =>
      new Promise<void>((done) => {
        resolve = done
      }),
  )
  await render()
  expect(allowAccountConnection).not.toHaveBeenCalled()
  await act(async () => upgradeButton().click())
  expect(upgradeButton().disabled).toBe(true)
  expect(host.querySelector<HTMLButtonElement>('[aria-label="断开 Codex"]')!.disabled).toBe(true)
  await act(async () => upgradeButton().click())
  expect(allowAccountConnection).toHaveBeenCalledOnce()
  expect(vi.mocked(allowAccountConnection).mock.calls[0][0]).toBe('connection')
  vi.mocked(listAgentConnections).mockResolvedValue({
    connections: [{ ...connection, accountAccess: true }],
    mcpUrl: 'http://localhost:3030/api/v1/mcp',
  })
  await act(async () => resolve())
  await settle()
  expect(upgradeButton()).toBeNull()
  expect(host.textContent).toContain('账号')
})

it('keeps the old scope on failure and does not retry authorization', async () => {
  vi.mocked(allowAccountConnection).mockRejectedValue(new Error('保存失败'))
  await render()
  await act(async () => upgradeButton().click())
  await settle()
  expect(document.body.textContent).toContain('保存失败')
  expect(upgradeButton().disabled).toBe(false)
  expect(allowAccountConnection).toHaveBeenCalledOnce()
  expect(listAgentConnections).toHaveBeenCalledOnce()
})
