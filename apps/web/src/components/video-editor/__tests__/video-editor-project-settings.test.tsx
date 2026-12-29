// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { ProjectSettings } from '../components/workspace/project-settings'
import { adjacentEditFrame, formatEditTimecode, projectSize } from '../utils/timeline'
import { textOverlayFrames } from '../utils/text-overlay-frames'
import { createSubtitle } from '../utils/subtitles'
import { defaultTranslate } from '../video-editor-context'
import { EDIT_FRAME_RATES, type VideoEditDocument } from '../types'

afterEach(() => {
  vi.unstubAllGlobals()
})

it('persists project settings and commits custom dimensions together', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: vi.fn<() => void>(),
  })
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const commit = vi.fn<(doc: VideoEditDocument) => void>()
  function Fixture() {
    const [doc, setDoc] = useState<VideoEditDocument>({
      version: 1,
      clips: [],
    })
    return (
      <TooltipProvider>
        <ProjectSettings
          doc={doc}
          disabled={false}
          onCommit={(next) => {
            commit(next)
            setDoc(next)
          }}
        />
      </TooltipProvider>
    )
  }
  const click = async (label: string) =>
    act(async () =>
      [...host.querySelectorAll('button')].find((el) => el.textContent === label)!.click(),
    )
  try {
    await act(async () => root.render(<Fixture />))
    await click('9:16')
    for (const [index, option] of ['720P', '50 fps'].entries()) {
      const trigger = host.querySelectorAll<HTMLElement>('[role="combobox"]')[index]
      await act(async () => {
        trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
      })
      const item = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
        (el) => el.textContent === option,
      )!
      await act(async () => item.click())
      expect(trigger.textContent).toBe(option)
    }
    const selected = JSON.parse(JSON.stringify(commit.mock.lastCall?.[0]))
    expect(selected).toMatchObject({
      aspectRatio: '9:16',
      resolution: 720,
      frameRate: 50,
    })
    expect(projectSize(selected)).toEqual({ width: 720, height: 1280 })
    await click(defaultTranslate('videoEditor.customRatio'))
    expect(commit.mock.lastCall?.[0].aspectRatio).toMatchObject({
      pixels: true,
      width: 720,
      height: 1280,
    })
    await act(async () => {
      host
        .querySelector('[role="combobox"]')!
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    })
    await act(async () =>
      [...document.querySelectorAll<HTMLElement>('[role="option"]')]
        .find((el) => el.textContent === defaultTranslate('videoEditor.projectRatio'))!
        .click(),
    )
    const inputs = host.querySelectorAll('input')
    commit.mockClear()
    for (const [index, value] of ['5', '4'].entries()) {
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
          inputs[index],
          value,
        )
        inputs[index].dispatchEvent(new Event('input', { bubbles: true }))
      })
    }
    expect(commit).not.toHaveBeenCalled()
    await act(async () => {
      inputs[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    expect(commit).toHaveBeenCalledOnce()
    expect(projectSize(commit.mock.lastCall![0])).toEqual({
      width: 900,
      height: 720,
    })
    expect(projectSize(commit.mock.lastCall![0], 480)).toEqual({
      width: 600,
      height: 480,
    })
  } finally {
    await act(async () => root.unmount())
    host.remove()
    delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView
  }
})

it.each(EDIT_FRAME_RATES)(
  'uses %i fps for navigation, timecode and animated subtitle samples',
  (rate) => {
    expect(adjacentEditFrame(1, 1, rate)).toBeCloseTo(1 + 1 / rate)
    expect(adjacentEditFrame(1, -1, rate)).toBeCloseTo(1 - 1 / rate)
    expect(formatEditTimecode(1 - 1 / rate, rate)).toBe('00:00:' + String(rate - 1))
    const frames = textOverlayFrames(
      [
        {
          ...createSubtitle('cue', 'cue', 0, 1),
          animation: { loop: { kind: 'pulse', duration: 1 } },
        },
      ],
      1,
      rate,
    )
    expect(frames).toHaveLength(rate + 1)
    expect(frames[1].time).toBeCloseTo(1 / rate)
  },
)

it('keeps custom pixel dimensions at their nearest export tier and rescales only for an override', () => {
  const doc: VideoEditDocument = {
    version: 1,
    clips: [],
    aspectRatio: { width: 1001, height: 751, pixels: true },
    resolution: 720,
  }
  expect(projectSize(doc)).toEqual({ width: 1002, height: 752 })
  expect(projectSize(doc, 480)).toEqual({ width: 640, height: 480 })
})
