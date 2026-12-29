// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { RunProgress } from '@/pages/agent/components/run/run-progress'
import type { AgentRunDetail, AgentStep } from '@opengencanvas/client/types/agent'

it('keeps current and unresolved steps visible, expands earlier completion and preserves row disclosure on updates', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
  }))
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const steps = Array.from({ length: 7 }, (_, index) => ({
    id: index + 1,
    kind: 'tool',
    name: 'update_todo_list',
    outcome: 'success',
  })) as AgentStep[]
  steps.push({
    id: 8,
    kind: 'tool',
    name: 'read_skill_file',
    outcome: 'error',
    errorCode: 'invalid_tool_arguments',
  } as AgentStep)
  steps.push({ id: 9, kind: 'tool', name: 'get_media_result', outcome: 'pending' } as AgentStep)
  const d = {
    run: { id: 'run', status: 'running', phase: 'tool' },
    steps,
    messages: [],
    interactions: [],
  } as unknown as AgentRunDetail
  const render = async () =>
    act(async () =>
      root.render(<RunProgress detail={d} media={[]} operations={[]} stale={false} />),
    )
  try {
    await render()
    expect(host.querySelector('[role="status"]')?.textContent).toContain('读取生成结果')
    expect(host.querySelectorAll('li[data-state="completed"]')).toHaveLength(4)
    expect(host.querySelectorAll('li[data-state="attention"]')).toHaveLength(1)
    expect(host.querySelectorAll('li[data-state="running"]')).toHaveLength(1)
    const earlier = Array.from(host.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('查看较早'),
    )!
    await act(async () => earlier.click())
    expect(host.querySelectorAll('li[data-state="completed"]')).toHaveLength(7)
    const failure = host.querySelector<HTMLButtonElement>('li[data-state="attention"] button')!
    await act(async () => failure.click())
    expect(failure.getAttribute('aria-expanded')).toBe('true')
    expect(host.textContent).toContain('工具参数不符合要求')
    d.steps = [
      ...d.steps,
      { id: 10, kind: 'tool', name: 'get_media_result', outcome: 'success' } as AgentStep,
    ]
    await render()
    expect(failure.getAttribute('aria-expanded')).toBe('true')
  } finally {
    await act(async () => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  }
})
