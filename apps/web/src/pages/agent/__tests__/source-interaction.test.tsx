// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { AgentResponse } from '@/pages/agent/components/conversation/agent-response'
import {
  AgentQuestionBar,
  parseCloudAgentFormAnswer,
} from '@/pages/agent/components/conversation/chat-ui'
import { canvasThemes } from '@/pages/agent/components/conversation/integration'

it.each([
  ['1. 检查输入\n2. 创建节点\n\n接下来您可以选择：\n\n1. 调整构图\n2. 继续生成', 2, '检查输入'],
  ['接下来您可以选择：\n1. 选项一\n2. 选项二\n3. 选项三\n4. 选项四\n5. 选项五', 0, '选项五'],
  ['接下来您可以选择：\n1. 调整构图\n2. 继续生成\n\n请先确认输入。', 0, '请先确认输入。'],
])('preserves all response content: %s', (text, actionCount, preserved) => {
  const host = document.createElement('div')
  host.innerHTML = renderToStaticMarkup(
    <AgentResponse
      text={text}
      streaming={false}
      followUps
      disabled={false}
      onCompose={vi.fn<(text: string) => void>()}
    />,
  )
  expect(host.querySelectorAll('[aria-label="后续操作"] button')).toHaveLength(actionCount)
  expect(host.textContent).toContain(preserved)
})

it('submits complete custom multi-select text without accumulating each keystroke', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const answer = vi.fn<(value: string) => void>()
  try {
    await act(async () =>
      root.render(
        <AgentQuestionBar
          theme={canvasThemes.dark}
          question={{
            questionId: 'question',
            question: '构图',
            kind: 'form',
            options: [],
            fields: [
              {
                id: 'composition',
                title: '构图',
                type: 'multi_select',
                required: true,
                allowCustom: true,
                options: [{ id: 'other', label: '自定义' }],
              },
            ],
          }}
          onAnswer={answer}
        />,
      ),
    )
    const button = (label: string) =>
      [...host.querySelectorAll('button')].find((el) => el.textContent?.includes(label))!
    await act(async () => button('自定义').click())
    await act(async () => button('确认并继续').click())
    expect(answer).not.toHaveBeenCalled()
    const input = host.querySelector('input')!
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    for (const value of ['横', '横向', '横向构图']) {
      await act(async () => {
        setter.call(input, value)
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })
    }
    await act(async () => button('确认并继续').click())
    expect(parseCloudAgentFormAnswer(answer.mock.calls[0]?.[0] ?? '')?.answers.composition).toBe(
      '横向构图',
    )
  } finally {
    await act(async () => root.unmount())
    host.remove()
  }
})
