// @vitest-environment jsdom
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { RunContent } from '@/pages/agent/components/run/run-content'
import type { AgentRunDetail, AgentStep } from '@opengencanvas/client/types/agent'

function render(
  steps: AgentStep[],
  run: Partial<AgentRunDetail['run']> = {},
  messages: AgentRunDetail['messages'] = [],
) {
  const detail = {
    run: { id: 'run', turn: 1, status: 'succeeded', recoveryAction: 'none', ...run },
    messages,
    interactions: [],
    steps,
  } as unknown as AgentRunDetail
  const host = document.createElement('div')
  host.innerHTML = renderToStaticMarkup(
    <RunContent
      detail={detail}
      userId="user"
      disabled={false}
      onRevise={vi.fn<(id: string) => void>()}
      onReload={vi.fn<() => void>()}
      onContinue={vi.fn<() => void>()}
      onResend={vi.fn<() => void>()}
      onCompose={vi.fn<(text: string) => void>()}
    />,
  )
  return host
}

const model = (id: number, text: string) =>
  ({ id, kind: 'model', outcome: 'success', previewText: text }) as AgentStep
const read = (id: number, outcome: AgentStep['outcome'] = 'success') =>
  ({
    id,
    kind: 'tool',
    name: 'read_skill_file',
    outcome,
    result: outcome === 'success' ? { details: { path: `references/part-${id}.md` } } : null,
  }) as AgentStep

it('renders text and tool groups in order without a second execution summary', () => {
  const host = render([
    model(1, '先读取资料'),
    read(2),
    model(3, '已确认第一部分'),
    read(4),
    model(5, '整理完成'),
  ])
  const rows = [...host.querySelectorAll('[data-from="assistant"], [data-slot="tool-row"]')]
  expect(rows.map((row) => row.textContent)).toEqual([
    expect.stringContaining('先读取资料'),
    '读取技能',
    expect.stringContaining('已确认第一部分'),
    '读取技能',
    expect.stringContaining('整理完成'),
  ])
  expect(host.querySelector('[data-slot="run-progress"]')).toBeNull()
  expect(host.textContent).not.toContain('已完成 2 项')
})

it('renders a server reply with no model step', () => {
  const host = render([], {}, [
    {
      id: 1,
      runId: 'run',
      role: 'assistant',
      content: { content: [{ type: 'text', text: '系统指令仅供内部使用。' }] },
      createdAt: '2026-11-19T01:00:00Z',
    },
  ])
  expect(host.querySelector('[data-from="assistant"]')?.textContent).toContain(
    '系统指令仅供内部使用。',
  )
  expect(host.querySelector('[data-slot="agent-run-status"]')).toBeNull()
})

it('keeps a pending tool in place and avoids duplicating its running indicator', () => {
  const host = render([model(1, '开始读取'), read(2, 'pending')], {
    status: 'running',
    phase: 'tool',
  })
  expect(host.querySelector('[data-slot="tool-row"]')?.getAttribute('aria-busy')).toBe('true')
  expect(host.querySelector('[data-slot="agent-run-status"]')).toBeNull()
})

it('still shows model activity when no tool is currently running', () => {
  const host = render([read(1)], { status: 'running', phase: 'model' })
  expect(host.querySelector('[data-slot="agent-run-status"]')?.textContent).toContain('思考中')
})

it('renders a partial reply without a simulated caret above the run status', () => {
  const host = render([{ ...model(1, '**正在整理**'), outcome: 'pending' }], {
    status: 'running',
    phase: 'responding',
  })
  expect(host.querySelector('[data-from="assistant"] strong')?.textContent).toBe('正在整理')
  expect(host.querySelector('[data-slot="message-content"]')?.textContent).toBe('正在整理')
  const statuses = host.querySelectorAll('[data-slot="agent-loading"]')
  expect(statuses).toHaveLength(1)
  expect(statuses[0]?.textContent).toContain('整理回复')
})

it('retains unresolved tool failures and stopped run status without the summary', () => {
  const host = render(
    [model(1, '开始读取'), { ...read(2, 'error'), errorCode: 'invalid_tool_arguments' }],
    { status: 'cancelled' },
  )
  expect(host.querySelector('[data-slot="tool-row"] .text-error')).not.toBeNull()
  expect(host.querySelector('[data-slot="agent-run-status"]')?.textContent).toContain('已停止')
})

it('groups an upstream rejection and its actions directly below the request, once per turn', () => {
  const host = render(
    [model(1, '已有回复')],
    { status: 'failed', errorCode: 'agent_upstream_rejected', recoveryAction: 'new_run' },
    [
      {
        id: 1,
        runId: 'run',
        role: 'user',
        content: { text: '继续整理' },
        createdAt: '2026-12-10T01:00:00Z',
      },
    ],
  )
  const card = host.querySelector('[data-slot="run-issue-card"]')
  expect(host.querySelector('[data-from="user"]')?.nextElementSibling).toBe(card)
  expect(card?.querySelector('[role="alert"]')?.textContent).toBe('失败上游拒绝了本次请求')
  expect([...card!.querySelectorAll('button')].map((button) => button.textContent)).toEqual([
    '重新读取状态',
    '填写继续指令',
  ])
  expect(host.textContent?.match(/上游拒绝了本次请求/g)).toHaveLength(1)
  expect(host.querySelector('[data-slot="agent-run-status"]')).toBeNull()
  expect(host.textContent).toContain('已有回复')
})

it.each(['failed', 'blocked', 'interrupted'] as const)(
  'keeps %s in a card even without an error code or recovery action',
  (status) => {
    const host = render([], { status })
    const card = host.querySelector('[data-slot="run-issue-card"]')
    expect(card?.querySelector('[role="alert"]')?.textContent).toBeTruthy()
    expect(host.querySelector('button')).toBeNull()
  },
)

const rejectedStep = { ...model(1, ''), outcome: 'error', status: 'rejected' } as AgentStep
const rejectedRun = {
  turn: 5,
  status: 'failed',
  errorCode: 'agent_upstream_rejected',
  recoveryAction: 'new_run',
} as const
const requestMessage = (text: string) => ({
  id: 1,
  runId: 'run',
  role: 'user' as const,
  content: { text },
  createdAt: '2026-12-10T01:00:00Z',
})

it('offers direct resend only for a rejected first model request', () => {
  const host = render([rejectedStep], rejectedRun, [requestMessage('整理素材')])
  const card = host.querySelector('[data-slot="run-issue-card"]')!
  expect([...card.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['重新发送原请求'])
  const partial = render([read(1), rejectedStep], rejectedRun, [requestMessage('整理素材')])
  expect(partial.textContent).not.toContain('重新发送原请求')
  expect(partial.textContent).toContain('填写继续指令')
})

it('points an old generated continuation back to its source without resending it', () => {
  const host = render([rejectedStep], rejectedRun, [
    requestMessage('请继续第 4 轮未完成的工作，先核对已有结果，保留已完成的操作。'),
  ])
  const card = host.querySelector('[data-slot="run-issue-card"]')!
  expect(card.textContent).toContain('回到第 4 轮')
  expect(card.querySelector('button')).toBeNull()
})

it('keeps unknown outcomes read-only even with a rejected step', () => {
  const host = render([rejectedStep], { ...rejectedRun, recoveryAction: 'check_result' }, [
    requestMessage('整理素材'),
  ])
  const card = host.querySelector('[data-slot="run-issue-card"]')!
  expect([...card.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['重新读取状态'])
})
