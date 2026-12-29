// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import { RecoveredToolHistory } from '@/pages/agent/components/run/recovered-tool-history'
import type { AgentStep } from '@opengencanvas/client/types/agent'

it('keeps recovered errors collapsed and permits inspecting them with a native button', async () => {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const steps = [
    {
      id: 1,
      name: 'update_todo_list',
      errorCode: 'invalid_tool_arguments',
      result: {
        details: {
          issues: [{ path: '/changes/0', rule: 'anyOf', message: '新建任务不能直接完成' }],
        },
      },
    },
  ] as AgentStep[]
  try {
    await act(async () => root.render(<RecoveredToolHistory steps={steps} />))
    expect(container.textContent).toBe('自动修复 1 项')
    const trigger = container.querySelector('button')!
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    await act(async () => trigger.click())
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    expect(container.textContent).toContain('已恢复')
    expect(container.querySelector('.text-error')).toBeNull()
    const row = container.querySelectorAll('button')[1]
    await act(async () => row.click())
    expect(container.textContent).toContain('新建任务不能直接完成')
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
})
