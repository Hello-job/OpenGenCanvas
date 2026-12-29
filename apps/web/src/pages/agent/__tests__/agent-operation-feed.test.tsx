// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { AgentOperationFeed } from '@/pages/agent/components/run/agent-operation-feed'
import { ToolChips } from '@/components/ui/beautiful-ui/tool-chips'
import { agentFeed } from '@/pages/agent/utils/feed'
import type { AgentFeedRecord } from '@/pages/agent/utils/feed'
import type { AgentRunDetail, AgentStep } from '@opengencanvas/client/types/agent'

it('shows one skill disclosure and preserves its open state while more files arrive', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const host = document.createElement('div')
  const root = createRoot(host)
  const steps = ['intake-options.json', 'packaging-brief.md', 'package-identity.md'].map(
    (path, index) =>
      ({
        id: index + 1,
        kind: 'tool',
        name: 'read_skill_file',
        outcome: 'success',
        result: { details: { path: `references/${path}` } },
      }) as unknown as AgentStep,
  )
  const render = (count: number) => {
    const detail = {
      run: { id: 'run', status: 'running' },
      steps: steps.slice(0, count),
      messages: [],
    } as unknown as AgentRunDetail
    const items = agentFeed(detail, [], []).flatMap((segment) =>
      segment.kind === 'operations' ? segment.items : [],
    )
    return <AgentOperationFeed items={items} userId="user" stale={false} />
  }
  try {
    await act(async () => root.render(render(2)))
    expect(host.querySelectorAll('[data-slot="tool-row"]')).toHaveLength(1)
    expect(host.textContent).toBe('读取技能')
    const button = host.querySelector('button')!
    expect(button.getAttribute('aria-expanded')).toBe('false')
    await act(async () => button.click())
    expect(host.textContent).toContain('references/intake-options.json')
    await act(async () => root.render(render(3)))
    expect(host.querySelectorAll('button')).toHaveLength(1)
    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(host.textContent).toContain('references/package-identity.md')
    await act(async () => button.click())
    expect(host.textContent).toBe('读取技能')
  } finally {
    await act(async () => root.unmount())
  }
})

function canvasRead(id: number, details?: Record<string, unknown>): AgentFeedRecord {
  return {
    id: String(id),
    role: 'tool',
    step: { id, name: 'canvas_get_state', outcome: 'success', result: { details } },
  } as unknown as AgentFeedRecord
}

it('shows actual read counts without nested controls or repeated receipts, including old records', () => {
  const host = document.createElement('div')
  host.innerHTML = renderToStaticMarkup(
    <AgentOperationFeed
      items={[
        canvasRead(1, { nodes: [{ id: 'one' }], totalNodes: 25 }),
        canvasRead(2, { nodes: [], totalNodes: 0 }),
        canvasRead(3),
      ]}
      userId="user"
      stale={false}
    />,
  )
  expect(host.querySelectorAll('[data-slot="canvas-read-activity"]')).toHaveLength(3)
  expect(host.querySelectorAll('button')).toHaveLength(1)
  expect(host.textContent).toContain('1 / 25 个节点')
  expect(host.textContent).toContain('0 个节点')
  expect(host.textContent).toContain('读取画布已读取')
  expect(host.textContent).not.toContain('画布状态已读取')
})

it('keeps failed reads visible without requiring expansion', () => {
  const item = canvasRead(1)
  item.step.outcome = 'error'
  item.step.errorCode = 'canvas_node_not_found'
  const host = document.createElement('div')
  host.innerHTML = renderToStaticMarkup(
    <AgentOperationFeed items={[item]} userId="user" stale={false} />,
  )
  expect(host.textContent).toContain('节点')
  expect(host.querySelector('.text-error')).not.toBeNull()
  expect(host.querySelector('button')).toBeNull()
})

it('retains one disclosure for real change details and expands failures by default', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const host = document.createElement('div')
  const root = createRoot(host)
  try {
    await act(async () =>
      root.render(
        <ToolChips
          steps={[
            {
              id: 'edit',
              icon: 'write',
              label: '修改画布',
              chip: '保存冲突',
              failed: true,
              detail: [{ text: '保存冲突' }, { text: '修改节点位置' }],
            },
          ]}
        />,
      ),
    )
    const buttons = host.querySelectorAll('button')
    expect(buttons).toHaveLength(1)
    expect(buttons[0].getAttribute('aria-expanded')).toBe('true')
    expect(host.textContent?.match(/保存冲突/g)).toHaveLength(1)
    expect(host.textContent).toContain('修改节点位置')
    await act(async () => buttons[0].click())
    expect(buttons[0].getAttribute('aria-expanded')).toBe('false')
    expect(host.textContent).not.toContain('修改节点位置')
  } finally {
    await act(async () => root.unmount())
  }
})
