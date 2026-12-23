// @vitest-environment jsdom
import { act, useEffect, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  ScriptPromptDraftContext,
  useScriptPromptDrafts,
} from '@/pages/canvas/hooks/use-script-prompt-drafts'
import { ScriptAssets } from '@/pages/canvas/components/nodes/script/assets'
import { createScriptDocument } from '@/pages/canvas/editor/script/document'
import type { ScriptDocument } from '@/types/script'

vi.mock('@/pages/canvas/components/nodes/script/asset-image-cell', () => ({
  ScriptAssetImageCell: () => <span>参考图</span>,
}))

let host: HTMLDivElement, root: Root
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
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
  const node = [...document.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.getAttribute('aria-label') === label || b.textContent?.trim() === label,
  )
  if (!node) throw new Error(`Missing button ${label}`)
  return node
}
async function click(label: string) {
  await act(async () => button(label).click())
}
async function input(label: string, value: string) {
  const element = document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(element, value)
    element.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
async function fixture() {
  const doc = createScriptDocument(),
    roleId = crypto.randomUUID()
  doc.assets = [{ id: roleId, kind: 'character', name: '旅人', description: '旧外套' }]
  doc.shots[0].description = '@旅人走进车站'
  doc.shots[0].assetIds = [roleId]
  doc.shots[0].imagePrompt = '@旅人出现在画面中'
  doc.shots[0].videoPrompt = '@旅人进入车站'
  let latest = doc,
    setExternal: (next: ScriptDocument) => void = () => {}
  let flushDrafts = () => true
  const onChange = vi.fn<(next: ScriptDocument) => void>()
  function Harness() {
    const [value, setValue] = useState(doc)
    const drafts = useScriptPromptDrafts()
    useEffect(() => {
      latest = value
      setExternal = setValue
      flushDrafts = drafts.flush
    }, [value, drafts])
    return (
      <ScriptPromptDraftContext value={drafts}>
        <ScriptAssets
          doc={value}
          nodes={[]}
          onChange={(next) => {
            onChange(next)
            setValue(next)
            return true
          }}
        />
      </ScriptPromptDraftContext>
    )
  }
  await act(async () => root.render(<Harness />))
  return {
    read: () => latest,
    onChange,
    flush: async () => {
      let saved = false
      await act(async () => {
        saved = flushDrafts()
      })
      return saved
    },
    external: async (next: ScriptDocument) => {
      await act(async () => setExternal(next))
    },
  }
}

it('keeps the name draft local, previews changed fields, cancels cleanly and then applies confirmed replacement', async () => {
  const f = await fixture()
  await input('旅人 名称', '游客')
  expect(f.read().assets[0].name).toBe('旅人')
  expect(f.onChange).not.toHaveBeenCalled()
  await click('保存 旅人 名称')
  expect(document.body.textContent).toContain('替换名称：旅人 → 游客')
  expect(document.body.textContent).toContain('@游客走进车站')
  expect(f.onChange).not.toHaveBeenCalled()
  await click('取消')
  expect((host.querySelector('input') as HTMLInputElement).value).toBe('旅人')
  await input('旅人 名称', '游客')
  await click('保存 旅人 名称')
  await click('确认替换')
  expect(f.read().assets[0].name).toBe('游客')
  expect(f.read().shots[0].imagePrompt).toBe('@游客出现在画面中')
  expect(f.read().shots[0].imagePromptState).toBe('stale')
  expect(f.onChange).toHaveBeenCalledOnce()
})

it('requires reviewing a fresh preview after another edit while confirmation is open', async () => {
  const f = await fixture()
  await input('旅人 名称', '游客')
  await click('保存 旅人 名称')
  await f.external({
    ...f.read(),
    shots: f.read().shots.map((s) => ({ ...s, description: '@旅人到达了新车站' })),
  })
  await click('确认替换')
  expect(document.body.textContent).toContain('脚本已更新，请重新核对')
  expect(f.onChange).not.toHaveBeenCalled()
  expect(f.read().shots[0].description).toBe('@旅人到达了新车站')
  await click('重新核对')
  expect(document.body.textContent).toContain('@游客到达了新车站')
  await click('确认替换')
  expect(f.read().shots[0].description).toBe('@游客到达了新车站')
})

it('defaults referenced deletion to keeping text and offers explicit clearing', async () => {
  const f = await fixture()
  await click('删除资产 旅人')
  expect(button('保留文字').getAttribute('aria-pressed')).toBe('true')
  await click('清除资产引用')
  await click('删除')
  expect(f.read().assets).toHaveLength(0)
  expect(f.read().shots[0].description).toBe('走进车站')
  expect(f.read().shots[0].assetIds).toEqual([])
})

it('blocks leaving with an unconfirmed asset name and flushes description drafts before leaving', async () => {
  const f = await fixture()
  await input('旅人 名称', '游客')
  expect(await f.flush()).toBe(false)
  expect(document.body.textContent).toContain('名称草稿尚未保存')
  expect(f.read().assets[0].name).toBe('旅人')
  await click('撤销 旅人 名称')
  const element = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="旅人 描述"]')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
      element,
      '新的外套',
    )
    element.dispatchEvent(new Event('input', { bubbles: true }))
  })
  expect(f.read().assets[0].description).toBe('旧外套')
  expect(await f.flush()).toBe(true)
  expect(f.read().assets[0].description).toBe('新的外套')
})
