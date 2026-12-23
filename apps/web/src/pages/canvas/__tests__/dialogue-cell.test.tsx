// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ScriptDialogueCell } from '@/pages/canvas/components/nodes/script/dialogue-cell'
import { createScriptShot } from '@/pages/canvas/editor/script/document'
import type { ScriptAsset } from '@/types/script'

let root: Root
let host: HTMLDivElement
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
  }))
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})
function button(label: string) {
  const value = [...document.querySelectorAll<HTMLButtonElement>('button')].find(
    (node) => node.getAttribute('aria-label') === label || node.textContent?.trim() === label,
  )
  if (!value) throw new Error(`Missing button: ${label}`)
  return value
}
async function click(label: string) {
  await act(async () => button(label).click())
}
async function text(value: string) {
  const input = document.querySelector<HTMLTextAreaElement>('textarea')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
function fixture() {
  const shot = { ...createScriptShot(), dialogue: '旧对白' }
  const assets: ScriptAsset[] = [
    { id: crypto.randomUUID(), kind: 'character', name: '小猫', description: '' },
  ]
  const onCommit = vi.fn<Parameters<typeof ScriptDialogueCell>[0]['onCommit']>()
  const props = { shot, assets, onCommit, label: '镜头 1 对白·旁白' }
  return { props, onCommit }
}
it('keeps edits local until save and converts a legacy line into structured dialogue', async () => {
  const { props, onCommit } = fixture()
  await act(async () => root.render(<ScriptDialogueCell {...props} />))
  await click(props.label)
  await text('新的对白')
  expect(onCommit).not.toHaveBeenCalled()
  await click('保存')
  expect(onCommit).toHaveBeenCalledExactlyOnceWith({
    dialogue: '新的对白',
    dialogueLines: [
      expect.objectContaining({ kind: 'speech', text: '新的对白', id: expect.any(String) }),
    ],
  })
})
it('cancels edits without writing and keeps failed/conflicting drafts open', async () => {
  const { props, onCommit } = fixture()
  await act(async () => root.render(<ScriptDialogueCell {...props} />))
  await click(props.label)
  await text('放弃的内容')
  await click('取消')
  expect(onCommit).not.toHaveBeenCalled()
  await click(props.label)
  await text('保留的内容')
  onCommit.mockReturnValue(false)
  await click('保存')
  expect(document.querySelector('[role="alert"]')?.textContent).toContain('草稿已保留')
  await act(async () =>
    root.render(<ScriptDialogueCell {...props} shot={{ ...props.shot, dialogue: '远端更新' }} />),
  )
  await click('保存')
  expect(onCommit).toHaveBeenCalledTimes(1)
  expect(document.querySelector('[role="alert"]')?.textContent).toContain('对白或角色已更新')
  expect(document.querySelector('textarea')?.value).toBe('保留的内容')
})
it('does not open an editor without write access', async () => {
  const { props, onCommit } = fixture()
  await act(async () => root.render(<ScriptDialogueCell {...props} disabled />))
  await click(props.label)
  expect(document.querySelector('textarea')).toBeNull()
  expect(onCommit).not.toHaveBeenCalled()
})
