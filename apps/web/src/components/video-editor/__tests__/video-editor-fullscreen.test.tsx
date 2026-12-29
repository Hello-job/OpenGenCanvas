// @vitest-environment jsdom
import { act, useLayoutEffect, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { VideoEditorPanel } from '../components/workspace/video-editor-panel'
import { useVideoEditor } from '../hooks/use-video-editor'
import { defaultTranslate as t } from '../video-editor-context'
import type { VideoEditDocument } from '../types'

vi.mock('../components/preview/edit-preview', () => ({
  EditPreview: ({ time, thumbnail }: { time: number; thumbnail?: boolean }) => (
    <canvas data-thumbnail={thumbnail} data-at={time} />
  ),
}))
const source = {
  id: 's',
  kind: 'video' as const,
  label: 'Video',
  url: 'blob:test',
  duration: 8,
  width: 1280,
  height: 720,
}
const initial: VideoEditDocument = {
  version: 1,
  frameRate: 25,
  clips: [
    {
      id: 'main',
      kind: 'video',
      source,
      start: 0,
      in: 0,
      out: 8,
      speed: 1,
      volume: 1,
      muted: false,
      fadeIn: 0,
      fadeOut: 0,
    },
  ],
}
let root: Root
let host: HTMLDivElement
let session: ReturnType<typeof useVideoEditor>
function Harness() {
  const [value, onChange] = useState(initial)
  const currentSession = useVideoEditor({ value, onChange, sources: [source] })
  useLayoutEffect(() => {
    session = currentSession
  })
  return <VideoEditorPanel session={currentSession} mediaPanel={<div />} />
}

const controls = () => host.querySelector<HTMLElement>('.edit-fullscreen-controls')
const stage = () => host.querySelector<HTMLElement>('.edit-preview-stage')!
async function click(label: string, parent: HTMLElement = host) {
  const button = parent.querySelector<HTMLButtonElement>(
    `button[aria-label="${t('videoEditor.' + label)}"]`,
  )!
  await act(async () => button.click())
}
beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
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
  await act(async () => root.render(<Harness />))
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('shows frame timecodes, previews a hover without seeking and commits only the released frame', async () => {
  expect(controls()).toBeNull()
  const opener = host.querySelector<HTMLButtonElement>(
    `button[aria-label="${t('videoEditor.fullscreen')}"]`,
  )!
  await act(async () => opener.focus())
  await click('fullscreen')
  expect(document.activeElement).toBe(stage())
  const bar = controls()!
  expect(bar.textContent).toContain('00:08:00')
  const slider = bar.querySelector<HTMLElement>('[role="slider"]')!
  vi.spyOn(slider.parentElement!, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(10, 0, 200, 32),
  )
  const pointer = async (type: string, x: number) =>
    act(async () => {
      slider.dispatchEvent(
        Object.assign(new MouseEvent(type, { bubbles: true, clientX: x }), {
          pointerId: 1,
          pointerType: 'mouse',
        }),
      )
    })
  const thumbnail = () => bar.querySelector('canvas[data-thumbnail=true]')?.getAttribute('data-at')
  await pointer('pointermove', 35)
  expect(thumbnail()).toBe('1')
  expect(session.time).toBe(0)
  await pointer('pointerdown', 60)
  await pointer('pointermove', 111)
  expect(thumbnail()).toBe('4.04')
  expect(slider.getAttribute('aria-valuetext')).toBe('00:04:01')
  expect(session.time).toBe(0)
  await pointer('pointerup', 135)
  expect(session.time).toBe(5)
  await act(async () => {
    slider.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
  })
  expect(session.time).toBeCloseTo(5.04)
  await pointer('pointerdown', 80)
  await pointer('pointercancel', 90)
  expect(session.time).toBeCloseTo(5.04)
  await pointer('pointerdown', 100)
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  })
  expect(controls()).toBeNull()
  expect(document.activeElement).toBe(opener)
  expect(host.querySelector('canvas[data-at]')?.getAttribute('data-at')).toBe('5.04')
})

it('hides controls after 2.5s of playback, wakes on movement and stays visible when paused', async () => {
  vi.useFakeTimers()
  await click('fullscreen')
  const bar = controls()!
  await click('play', bar)
  const advance = async (ms: number) =>
    act(async () => {
      vi.advanceTimersByTime(ms)
    })
  await advance(2499)
  expect(bar.dataset.idle).toBeUndefined()
  await advance(1)
  expect(bar.dataset.idle).toBe('true')
  await act(async () => {
    stage().dispatchEvent(new MouseEvent('pointermove', { bubbles: true }))
  })
  expect(bar.dataset.idle).toBeUndefined()
  await act(async () => bar.querySelector<HTMLElement>('[role="slider"]')!.focus())
  await advance(3000)
  expect(bar.dataset.idle).toBeUndefined()
  await click('pause', bar)
  await advance(3000)
  expect(bar.dataset.idle).toBeUndefined()
  await click('mutePreview', bar)
  expect(bar.querySelector(`[aria-label="${t('videoEditor.unmutePreview')}"]`)).not.toBeNull()
  await click('exitFullscreen', bar)
  expect(controls()).toBeNull()
})

it('mounts and dismisses the same controls for native fullscreen', async () => {
  let active: Element | null = null
  Object.defineProperty(document, 'fullscreenElement', {
    configurable: true,
    get: () => active,
  })
  stage().requestFullscreen = vi.fn<() => Promise<void>>(async () => {
    active = stage()
    document.dispatchEvent(new Event('fullscreenchange'))
  })
  try {
    await click('fullscreen')
    expect(controls()).not.toBeNull()
    expect(host.querySelector('[data-window-preview]')).toBeNull()
    await act(async () => {
      active = null
      document.dispatchEvent(new Event('fullscreenchange'))
    })
    expect(controls()).toBeNull()
  } finally {
    Reflect.deleteProperty(document, 'fullscreenElement')
  }
})

it('steps to the adjacent frame when playback stops between two frames', async () => {
  await click('fullscreen')
  const slider = controls()!.querySelector<HTMLElement>('[role="slider"]')!
  await act(async () => session.setTime(1.03))
  await act(async () => {
    slider.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
  })
  expect(session.time).toBeCloseTo(1.04)
  await act(async () => session.setTime(1.01))
  await act(async () => {
    slider.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
  })
  expect(session.time).toBeCloseTo(1)
})

vi.mock('@opengencanvas/ui/components/ui/toast-provider', () => ({
  useNotifications: () => ({ info() {}, error() {}, dismiss() {} }),
}))
