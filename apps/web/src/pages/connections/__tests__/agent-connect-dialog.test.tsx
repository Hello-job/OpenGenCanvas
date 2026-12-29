// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '@opengencanvas/ui/components/ui/toast-provider'
import { AgentConnectDialog } from '@/pages/connections/components/agent-connect-dialog'
import { listAgentConnections } from '@/pages/connections/services/connectors'

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a href="/connections">{children}</a>,
}))
vi.mock('@/pages/connections/services/connectors', () => ({
  listAgentConnections: vi.fn<typeof listAgentConnections>(),
}))

const canvas = { id: '6b837c8f-f166-4119-9299-b6f550199e5e', name: '加号交互验收' }
let host: HTMLDivElement
let root: Root
let client: QueryClient
const copy = vi.fn<(text: string) => Promise<void>>()
const leave = vi.fn<() => Promise<void>>()
const onOpenChange = vi.fn<(open: boolean) => void>()

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.resetAllMocks()
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  }))
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: copy } })
  copy.mockResolvedValue()
  leave.mockResolvedValue()
  vi.mocked(listAgentConnections).mockResolvedValue({
    connections: [],
    mcpUrl: 'http://localhost:3030/api/v1/mcp',
  })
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

async function render(open = true) {
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <ToastProvider modalErrors>
          <AgentConnectDialog
            open={open}
            onOpenChange={onOpenChange}
            canvas={canvas}
            onSaveAndLeave={leave}
          />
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
function button(text: string) {
  return [...document.querySelectorAll('button')].find((node) => node.textContent === text)!
}

it('loads setup only when opened and encodes the actual canvas in client composer links', async () => {
  await render(false)
  expect(listAgentConnections).not.toHaveBeenCalled()
  await render()
  expect(listAgentConnections).toHaveBeenCalledOnce()
  const dialog = document.querySelector('[role="dialog"]')!
  expect(dialog.textContent).toContain(canvas.name)
  expect(dialog.textContent).toContain('设置 → MCP servers')
  expect(dialog.textContent).toContain('无需逐张授权')
  expect(dialog.textContent).toContain('复制和打开不会自动发送任务')
  expect(button('Codex')).toBeUndefined()
  expect(button('ChatGPT')).toBeDefined()
  const desktop = dialog.querySelector<HTMLAnchorElement>('a[href^="codex:"]')!
  expect(desktop.textContent).toContain('在 ChatGPT 打开')
  expect(new URL(desktop.href).searchParams.get('prompt')).toContain(canvas.id)
  expect(copy).not.toHaveBeenCalled()
  expect(leave).not.toHaveBeenCalled()
  await act(async () => button('Claude').click())
  expect(dialog.querySelectorAll('a[href^="claude:"]')).toHaveLength(2)
  await act(async () => button('复制提示词').click())
  expect(copy.mock.calls[0][0]).toContain(canvas.name)
  expect(copy.mock.calls[0][0]).toContain('http://localhost:3030/api/v1/mcp')
  expect(dialog.textContent).toContain('提示词已复制')
})

it('shows client-specific onboarding and copies the actual MCP address from the main instructions', async () => {
  await render()
  expect(document.body.textContent).toContain('同一台电脑的 ChatGPT 桌面端')
  const address = document.querySelector<HTMLButtonElement>('[aria-label="复制 MCP 地址"]')!
  await act(async () => address.click())
  expect(copy).toHaveBeenCalledExactlyOnceWith('http://localhost:3030/api/v1/mcp')
  await act(async () => button('WorkBuddy').click())
  expect(document.body.textContent).toContain('连接器 → 自定义连接器 → MCP 服务管理')
  expect(document.body.textContent).toContain('WorkBuddy 客户端的对话中粘贴')
  expect(document.body.textContent).not.toContain('设置 → MCP servers')
})

it('does not enable copying or opening a client when the real endpoint cannot be read', async () => {
  vi.mocked(listAgentConnections).mockRejectedValue(new Error('连接读取失败'))
  await render()
  expect(button('复制提示词').disabled).toBe(true)
  expect(document.querySelector('a[href^="codex:"]')).toBeNull()
  expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain('连接读取失败')
  await act(async () => button('复制提示词').click())
  expect(copy).not.toHaveBeenCalled()
})

it('shows clipboard failure and keeps the dialog available without claiming a connection', async () => {
  copy.mockRejectedValue(new Error('剪贴板权限被拒绝'))
  await render()
  await act(async () => button('复制提示词').click())
  expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain('剪贴板权限被拒绝')
  expect(
    [...document.querySelectorAll('[role="status"]')].map((node) => node.textContent).join(''),
  ).not.toContain('已连接')
  expect(document.body.textContent).not.toContain('提示词已复制')
  expect(button('复制提示词').disabled).toBe(false)
})

it('locks duplicate operations during saving and preserves the dialog on a failed handoff', async () => {
  let reject: (cause: Error) => void = () => {}
  leave.mockImplementation(
    () =>
      new Promise((_resolve, fail) => {
        reject = fail
      }),
  )
  await render()
  await act(async () => button('保存并返回工作台').click())
  expect(button('复制提示词').disabled).toBe(true)
  expect(button('ChatGPT').disabled).toBe(true)
  expect(document.querySelector<HTMLButtonElement>('[aria-label="关闭连接弹窗"]')!.disabled).toBe(
    true,
  )
  await act(async () => button('处理中…').click())
  expect(leave).toHaveBeenCalledOnce()
  await act(async () => reject(new Error('保存失败')))
  expect(document.querySelector('[role="dialog"]')).not.toBeNull()
  expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain('保存失败')
  expect(onOpenChange).not.toHaveBeenCalled()
})
