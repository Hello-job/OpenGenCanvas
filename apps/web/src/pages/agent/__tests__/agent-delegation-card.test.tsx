// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { AgentDelegationCard } from '@/pages/agent/components/run/agent-delegation-card'
import { agentFeed } from '@/pages/agent/utils/feed'
import type { AgentRunDetail } from '@opengencanvas/client/types/agent'

const child = {
  id: 'delegation',
  stepId: 2,
  title: '制作字幕',
  run: { id: 'child', status: 'succeeded', errorCode: '', phase: 'finished' },
  steps: [{ id: 3, kind: 'tool', name: 'code_publish', outcome: 'success' }],
  interactions: [],
  publications: [
    {
      id: 'publication',
      files: [{ id: 'file', path: 'captions.srt', url: '/api/v1/agent/skill-outputs/file' }],
    },
  ],
} as unknown as NonNullable<AgentRunDetail['delegations']>[number]

it('uses a single durable child card at the delegation tool position', () => {
  const detail = {
    run: { id: 'parent' },
    messages: [],
    delegations: [child],
    steps: [
      { id: 1, kind: 'model', previewText: '先准备字幕', outcome: 'success' },
      { id: 2, kind: 'tool', name: 'delegate_code', outcome: 'pending' },
    ],
  } as unknown as AgentRunDetail
  const segments = agentFeed(detail, [], [])
  expect(segments).toHaveLength(2)
  expect(segments[1].kind).toBe('message')
  expect(segments[1].kind === 'message' && segments[1].item.delegation?.id).toBe('delegation')
})

it('keeps published downloads visible while execution details are collapsed', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const host = document.createElement('div')
  const root = createRoot(host)
  try {
    await act(async () =>
      root.render(<AgentDelegationCard delegation={child} userId="user" stale={false} />),
    )
    expect(host.querySelector('a')?.getAttribute('href')).toBe('/api/v1/agent/skill-outputs/file')
    expect(host.textContent).not.toContain('发布代码成果')
    await act(async () => host.querySelector('button')!.click())
    expect(host.textContent).toContain('发布代码成果')
    expect(host.querySelector('button')?.getAttribute('aria-expanded')).toBe('true')
  } finally {
    await act(async () => root.unmount())
  }
})

it('never presents an uncertain child as completed or automatically retries it', () => {
  const html = renderToStaticMarkup(
    <AgentDelegationCard
      userId="user"
      stale={false}
      delegation={{
        ...child,
        publications: [],
        run: { ...child.run, status: 'uncertain', errorCode: 'agent_result_uncertain' },
      }}
    />,
  )
  expect(html).toContain('结果未知')
  expect(html).not.toContain('已完成')
  expect(html).not.toContain('重试')
})
