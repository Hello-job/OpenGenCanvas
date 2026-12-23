// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  ApprovalCard,
  type ApprovalAnswers,
  type ApprovalQuestion,
} from '@/components/ui/beautiful-ui/approval-card'
import { TaskRows } from '@/components/ui/beautiful-ui/task-rows'
import { ThinkingState } from '@/components/ui/beautiful-ui/thinking-state'

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})
const button = (text: string) =>
  [...host.querySelectorAll('button')].find((el) => el.textContent?.trim() === text)!
async function input(label: string, text: string) {
  const el = host.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, text)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

it('submits actual option IDs and custom text only after deliberate final confirmation', async () => {
  const questions: ApprovalQuestion[] = [
    {
      id: 'ratio',
      q: '构图',
      type: 'radio',
      allowCustom: true,
      options: [{ id: 'wide', label: '横向' }],
    },
    {
      id: 'details',
      q: '细节',
      type: 'checkbox',
      allowCustom: true,
      options: [
        { id: 'light', label: '柔和光线' },
        { id: 'scene', label: '室内场景' },
      ],
    },
  ]
  const submit = vi.fn<(answers: ApprovalAnswers) => void>()
  const render = (disabled = false) =>
    root.render(<ApprovalCard questions={questions} disabled={disabled} onSubmitted={submit} />)
  await act(async () => render())
  await act(async () => button('横向').click())
  expect(submit).not.toHaveBeenCalled()
  expect(host.querySelector('h3')?.textContent).toBe('细节')
  expect(document.activeElement).toBe(host.querySelector('h3'))
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="上一题"]')!.click())
  expect(button('横向').getAttribute('aria-pressed')).toBe('true')
  await act(async () => button('横向').click())
  await act(async () => button('柔和光线').click())
  expect(host.querySelector('h3')?.textContent).toBe('细节')
  await act(async () => button('室内场景').click())
  await input('细节：自定义回答', '保留商品包装文字')
  await act(async () => render(true))
  expect(button('确认并继续').disabled).toBe(true)
  await act(async () => button('确认并继续').click())
  expect(submit).not.toHaveBeenCalled()
  await act(async () => render())
  await act(async () => button('确认并继续').click())
  expect(submit).toHaveBeenCalledExactlyOnceWith({
    ratio: { selected: ['wide'], custom: '' },
    details: { selected: ['light', 'scene'], custom: '保留商品包装文字' },
  })
})

it('keeps the last single choice pending until final confirmation', async () => {
  const submit = vi.fn<(answers: ApprovalAnswers) => void>()
  await act(async () =>
    root.render(
      <ApprovalCard
        questions={[
          {
            id: 'last',
            q: '用途',
            type: 'radio',
            allowCustom: false,
            options: [{ id: 'poster', label: '海报' }],
          },
        ]}
        onSubmitted={submit}
      />,
    ),
  )
  await act(async () => button('海报').click())
  expect(submit).not.toHaveBeenCalled()
  expect(button('海报').getAttribute('aria-pressed')).toBe('true')
  await act(async () => button('确认并继续').click())
  expect(submit).toHaveBeenCalledExactlyOnceWith({ last: { selected: ['poster'], custom: '' } })
})

it('does not submit skipped questions or lose a custom-only answer when navigating back', async () => {
  const submit = vi.fn<(answers: ApprovalAnswers) => void>()
  const questions: ApprovalQuestion[] = [
    { id: 'first', q: '第一题', type: 'radio', allowCustom: true, options: [] },
    { id: 'second', q: '第二题', type: 'radio', allowCustom: true, options: [] },
  ]
  await act(async () => root.render(<ApprovalCard questions={questions} onSubmitted={submit} />))
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="下一题"]')!.click())
  await input('第二题：自定义回答', '完整回答')
  await act(async () => button('确认并继续').click())
  expect(submit).not.toHaveBeenCalled()
  await input('第一题：自定义回答', '商品包装')
  await act(async () => button('下一题').click())
  expect(host.querySelector<HTMLInputElement>('[aria-label="第二题：自定义回答"]')?.value).toBe(
    '完整回答',
  )
  await act(async () => button('确认并继续').click())
  expect(submit.mock.calls[0][0].second.custom).toBe('完整回答')
})

it('keeps live and failed states until real props change, never a demo timeout', async () => {
  vi.useFakeTimers()
  await act(async () =>
    root.render(
      <>
        <ThinkingState working rows={[{ id: 'r', primary: '读取实际输入' }]} />
        <TaskRows
          rows={[
            {
              key: 't',
              label: '生成商品图',
              status: 'failed',
              statusLabel: '失败',
              detail: '可以重新核对',
            },
          ]}
        />
      </>,
    ),
  )
  await act(async () => vi.advanceTimersByTime(30000))
  expect(host.querySelector('[role="status"]')?.textContent).toBe('思考中')
  expect(host.querySelector('[aria-label="思考中"]')?.getAttribute('aria-expanded')).toBe('false')
  expect(host.textContent).toContain('失败')
  expect(host.textContent).not.toContain('已完成')
  await act(async () =>
    root.render(<ThinkingState working={false} rows={[{ id: 'r', primary: '读取实际输入' }]} />),
  )
  expect(host.querySelector('button')?.getAttribute('aria-expanded')).toBe('false')
  expect(host.querySelector('button')?.getAttribute('aria-label')).toBe('思考过程')
})
