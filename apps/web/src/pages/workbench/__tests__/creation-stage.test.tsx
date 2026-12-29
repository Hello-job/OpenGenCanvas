// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CreationStage } from '../components/creation-stage'
import type { CreationMode } from '@/lib/workbench/modes'

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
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

const tabs = () => [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
const selected = () => host.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')!

it('switches the current composer and its backdrop together, including by keyboard', async () => {
  function Home() {
    const [mode, setMode] = useState<CreationMode>('agent')
    return (
      <CreationStage mode={mode} personal locked={false} onChange={setMode}>
        <textarea aria-label={mode} />
      </CreationStage>
    )
  }
  await act(async () => root.render(<Home />))
  expect(tabs().map((tab) => tab.getAttribute('aria-label'))).toEqual(['Agent', '图片', '视频'])
  const tint = () => host.querySelector('.creation-horizon')!.className
  const initial = tint()
  await act(async () => tabs()[1].click())
  expect(tint()).not.toBe(initial)
  expect(selected().getAttribute('aria-controls')).toBe(host.querySelector('[role="tabpanel"]')?.id)
  host.querySelector('textarea')!.value = '图片草稿'
  await act(async () => {
    selected().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
  })
  expect(document.activeElement).toBe(selected())
  expect(host.querySelectorAll('textarea')).toHaveLength(1)
  expect(host.querySelector('textarea')!.getAttribute('aria-label')).toBe('video')
  expect(host.querySelector('textarea')!.value).toBe('')
})

it('keeps Agent out of team spaces and blocks mode changes while busy', async () => {
  const onChange = vi.fn<(mode: CreationMode) => void>()
  const render = (locked: boolean) =>
    root.render(
      <CreationStage mode="image" personal={false} locked={locked} onChange={onChange}>
        <textarea />
      </CreationStage>,
    )
  await act(async () => render(false))
  expect(tabs().map((tab) => tab.getAttribute('aria-label'))).toEqual(['图片', '视频'])
  expect(tabs()[0]).toBe(selected())
  await act(async () => selected().click())
  await act(async () => render(true))
  expect(tabs().every((tab) => tab.disabled)).toBe(true)
  await act(async () => tabs()[1].click())
  expect(onChange).not.toHaveBeenCalled()
})

it('keeps linked tools accessible without adding them to the home tabs', async () => {
  const onChange = vi.fn<(mode: CreationMode) => void>()
  await act(async () =>
    root.render(
      <CreationStage mode="digitalHuman" personal locked={false} onChange={onChange}>
        <textarea />
      </CreationStage>,
    ),
  )
  expect(tabs().map((tab) => tab.getAttribute('aria-label'))).toEqual(['Agent', '图片', '视频'])
  expect(host.querySelector('section[aria-label="数字人"] textarea')).not.toBeNull()
  await act(async () => tabs()[2].click())
  expect(onChange).toHaveBeenCalledWith('video')
})
