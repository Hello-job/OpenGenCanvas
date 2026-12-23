// @vitest-environment jsdom
import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ScriptPromptTrackEditor } from '@/pages/canvas/components/nodes/script/prompt-track-editor'
import {
  ScriptPromptDraftContext,
  useScriptPromptDrafts,
} from '@/pages/canvas/hooks/use-script-prompt-drafts'
import { ScriptShots } from '@/pages/canvas/components/nodes/script/shots'
import { createScriptDocument } from '@/pages/canvas/editor/script/document'

let root: Root
let host: HTMLDivElement
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.useFakeTimers()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.useRealTimers()
})
async function type(value: string, index = 0) {
  const field = host.querySelectorAll('textarea')[index]
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, value)
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
it('debounces a track for 500ms and flushes blur without duplicating the write', async () => {
  const onCommit = vi.fn<(value: string) => void>()
  await act(async () =>
    root.render(
      <ScriptPromptTrackEditor value="原提示词" label="图片提示词" onCommit={onCommit} />,
    ),
  )
  await type('新提示词')
  await act(async () => {
    vi.advanceTimersByTime(499)
  })
  expect(onCommit).not.toHaveBeenCalled()
  await act(async () => {
    vi.advanceTimersByTime(1)
  })
  expect(onCommit).toHaveBeenCalledExactlyOnceWith('新提示词')
  await act(async () =>
    host.querySelector('textarea')!.dispatchEvent(new FocusEvent('focusout', { bubbles: true })),
  )
  expect(onCommit).toHaveBeenCalledTimes(1)
})
it('waits for composition to finish before scheduling a commit', async () => {
  const onCommit = vi.fn<(value: string) => void>()
  await act(async () =>
    root.render(<ScriptPromptTrackEditor value="" label="图片提示词" onCommit={onCommit} />),
  )
  await act(async () =>
    host
      .querySelector('textarea')!
      .dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true })),
  )
  await type('输入中')
  await act(async () => {
    vi.advanceTimersByTime(600)
  })
  expect(onCommit).not.toHaveBeenCalled()
  await act(async () =>
    host
      .querySelector('textarea')!
      .dispatchEvent(new CompositionEvent('compositionend', { bubbles: true })),
  )
  await act(async () => {
    vi.advanceTimersByTime(500)
  })
  expect(onCommit).toHaveBeenCalledExactlyOnceWith('输入中')
})
it('blocks a close flush on conflict or failed write and preserves the local draft', async () => {
  const onCommit = vi.fn<(value: string) => boolean>().mockReturnValue(false)
  let registry!: ReturnType<typeof useScriptPromptDrafts>
  function Harness({ value }: { value: string }) {
    const drafts = useScriptPromptDrafts()
    useEffect(() => {
      registry = drafts
    }, [drafts])
    return (
      <ScriptPromptDraftContext.Provider value={drafts}>
        <ScriptPromptTrackEditor value={value} label="图片提示词" onCommit={onCommit} />
      </ScriptPromptDraftContext.Provider>
    )
  }
  await act(async () => root.render(<Harness value="原提示词" />))
  await type('本地编辑')
  await act(async () => {
    expect(registry.flush()).toBe(false)
  })
  expect(onCommit).toHaveBeenCalledExactlyOnceWith('本地编辑')
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('草稿已保留')
  await act(async () => root.render(<Harness value="最新结果" />))
  await act(async () => {
    expect(registry.flush()).toBe(false)
  })
  expect(onCommit).toHaveBeenCalledTimes(1)
  expect(host.querySelector('textarea')!.value).toBe('本地编辑')
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('提示词已更新')
  await act(async () =>
    host
      .querySelector('textarea')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
  )
  expect(host.querySelector('textarea')!.value).toBe('最新结果')
  expect(registry.flush()).toBe(true)
})
it('flushes both tracks against the latest document without reverting the first update', async () => {
  let current = createScriptDocument()
  const initial = current
  let registry!: ReturnType<typeof useScriptPromptDrafts>
  function Harness() {
    const drafts = useScriptPromptDrafts()
    useEffect(() => {
      registry = drafts
    }, [drafts])
    return (
      <ScriptPromptDraftContext.Provider value={drafts}>
        <ScriptShots
          doc={initial}
          getDocument={() => current}
          composedView
          allowStructure={false}
          onChange={(value) => {
            current = value
            return true
          }}
        />
      </ScriptPromptDraftContext.Provider>
    )
  }
  await act(async () => root.render(<Harness />))
  const fields = [...host.querySelectorAll<HTMLTextAreaElement>('textarea')]
  const imageIndex = fields.findIndex(
    (field) => field.getAttribute('aria-label') === '镜头 1 图片提示词',
  )
  const videoIndex = fields.findIndex(
    (field) => field.getAttribute('aria-label') === '镜头 1 视频提示词',
  )
  await type('静态画面', imageIndex)
  await type('动态镜头', videoIndex)
  await act(async () => {
    expect(registry.flush()).toBe(true)
  })
  expect(current.shots[0].imagePrompt).toBe('静态画面')
  expect(current.shots[0].videoPrompt).toBe('动态镜头')
  expect(current.shots[0].composed).toBe(true)
  expect(current.revision).toBe(initial.revision + 2)
})
