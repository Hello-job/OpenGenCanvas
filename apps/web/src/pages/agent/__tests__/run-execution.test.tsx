import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { RunExecution } from '@/pages/agent/components/run/run-execution'
import type { AgentRunDetail } from '@opengencanvas/client/types/agent'

it.each([false, true])('distinguishes an unknown model reply from unknown media (%s)', (media) => {
  const detail = {
    run: {
      status: 'uncertain',
      errorCode: 'agent_result_uncertain',
      recoveryAction: 'check_result',
    },
  } as unknown as AgentRunDetail
  const html = renderToStaticMarkup(
    <RunExecution
      detail={detail}
      onReload={vi.fn<() => void>()}
      onContinue={vi.fn<() => void>()}
      disabled={false}
      uncertainResult={media}
    />,
  )
  expect(html).toContain('data-slot="run-issue-card"')
  expect(html).toContain(media ? '生成结果尚未确认' : '模型响应未确认')
  expect(html).not.toContain(media ? '模型响应未确认' : '重复生成')
  expect(html).not.toContain('准备继续')
})

it.each(['failed', 'uncertain'] as const)(
  'shows a separate memory %s without offering to rerun completed work',
  (status) => {
    const detail = {
      run: { status: 'succeeded', errorCode: '', recoveryAction: 'none', memoryWrite: { status } },
    } as unknown as AgentRunDetail
    const html = renderToStaticMarkup(
      <RunExecution
        detail={detail}
        onReload={vi.fn<() => void>()}
        onContinue={vi.fn<() => void>()}
        disabled={false}
      />,
    )
    expect(html).toContain('data-slot="run-issue-card"')
    expect(html).toContain('任务已完成')
    expect(html).toContain(status === 'failed' ? '记忆写入失败' : '记忆写入未确认')
    expect(html).not.toContain('准备继续')
    expect(html).not.toContain('<button')
  },
)
