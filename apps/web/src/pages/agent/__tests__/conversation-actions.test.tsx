// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { AgentResponse } from '@/pages/agent/components/conversation/agent-response'
import { ApprovalCard, type ApprovalAnswers } from '@/components/ui/beautiful-ui/approval-card'

it.each([
  ['1. 检查输入\n2. 创建节点\n\n接下来您可以选择：\n\n1. 调整构图\n2. 继续生成', 2, '检查输入'],
  ['下一步可以选择：\n1. 重复\n2. 重复', 0, '重复'],
  ['```md\n下一步可以选择：\n1. 不提取', 0, '不提取'],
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
  const answer = vi.fn<(value: ApprovalAnswers) => void>()
  try {
    await act(async () =>
      root.render(
        <ApprovalCard
          questions={[
            {
              id: 'composition',
              q: '构图',
              type: 'checkbox',
              allowCustom: true,
              options: [{ id: 'center', label: '居中' }],
            },
          ]}
          onSubmitted={answer}
        />,
      ),
    )
    const button = (label: string) =>
      [...host.querySelectorAll('button')].find((el) => el.textContent?.includes(label))!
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
    expect(answer).toHaveBeenCalledOnce()
    expect(answer.mock.calls[0]?.[0].composition).toEqual({ selected: [], custom: '横向构图' })
  } finally {
    await act(async () => root.unmount())
    host.remove()
  }
})

it('keeps streamed code literal and copies only the source after completion', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const host = document.createElement('div')
  const root = createRoot(host)
  const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined)
  const previous = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  const example = 'const html = "<b>example</b>"'
  const response = (streaming: boolean) => (
    <AgentResponse
      text={'~~~txt\n' + example + '\n~~~'}
      streaming={streaming}
      followUps={false}
      disabled={false}
      onCompose={vi.fn<(value: string) => void>()}
    />
  )
  try {
    await act(async () => root.render(response(true)))
    expect(host.querySelector('pre')?.textContent).toContain(example)
    await act(async () => root.render(response(false)))
    expect(host.querySelector('pre b')).toBeNull()
    const copy = host.querySelector<HTMLButtonElement>('button[aria-label="复制代码"]')
    expect(copy).not.toBeNull()
    await act(async () => copy!.click())
    expect(writeText).toHaveBeenCalledWith(example)
    expect(host.querySelector('[aria-label="已复制"]')).not.toBeNull()
  } finally {
    await act(async () => root.unmount())
    if (previous) Object.defineProperty(navigator, 'clipboard', previous)
    else Reflect.deleteProperty(navigator, 'clipboard')
  }
})
