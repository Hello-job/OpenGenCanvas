// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { EditExportMenu, type ProjectExportActions } from '../components/workspace/edit-export-menu'
import type { VideoEditorExportSettings } from '../types'

let root: Root
let container: HTMLDivElement
const onExport = vi.fn<() => void>()
async function render(
  recommendedResolution?: VideoEditorExportSettings['resolution'],
  projectResolution?: VideoEditorExportSettings['resolution'],
  projectExport?: ProjectExportActions,
) {
  await act(async () =>
    root.render(
      <EditExportMenu
        disabled={false}
        recommendedResolution={recommendedResolution}
        projectResolution={projectResolution}
        actions={[{ id: 'local', label: 'Local' }]}
        projectExport={projectExport}
        onExport={onExport}
      />,
    ),
  )
}
async function click(selector: string) {
  const element = document.querySelector<HTMLElement>(selector)
  expect(element).not.toBeNull()
  await act(async () => element!.click())
}
const resolutionField = () => document.querySelector('[aria-label="Resolution"]')

async function openMenu() {
  await act(async () =>
    container
      .querySelector('button')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })),
  )
}

beforeEach(() => {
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
  onExport.mockClear()
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView
  vi.unstubAllGlobals()
})

it.each([480, 720, 1080] as const)(
  'defaults to the suggested %iP and exports that resolution',
  async (value) => {
    await render(value)
    await click('[aria-label="Export"]')
    expect(resolutionField()?.textContent).toContain(`${value}P (recommended)`)
    const confirm = [...document.querySelectorAll('button')].find(
      (button) => button.textContent === 'Confirm',
    )!
    await act(async () => confirm.click())
    expect(onExport).toHaveBeenCalledWith('local', {
      resolution: value,
      format: 'mp4',
    })
  },
)

it('keeps all resolutions available and preserves a manual choice across reopening and new recommendations', async () => {
  await render(480)
  await click('[aria-label="Export"]')
  await act(async () => {
    resolutionField()!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }),
    )
  })
  expect(
    [...document.querySelectorAll('[role="option"]')].map((option) => option.textContent),
  ).toEqual(['480P (recommended)', '720P', '1080P'])
  const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (option) => option.textContent === '1080P',
  )!
  await act(async () => option.click())
  expect(resolutionField()?.textContent).toBe('1080P')
  const cancel = [...document.querySelectorAll('button')].find(
    (button) => button.textContent === 'Cancel',
  )!
  await act(async () => cancel.click())
  await render(720)
  await click('[aria-label="Export"]')
  expect(resolutionField()?.textContent).toBe('1080P')
  const confirm = [...document.querySelectorAll('button')].find(
    (button) => button.textContent === 'Confirm',
  )!
  await act(async () => confirm.click())
  expect(onExport).toHaveBeenCalledWith('local', {
    resolution: 1080,
    format: 'mp4',
  })
})

it('uses the project resolution ahead of the device recommendation', async () => {
  await render(480, 720)
  await click('[aria-label="Export"]')
  expect(resolutionField()?.textContent).toBe('720P')
})

it('lists video and project commands under one trigger and routes each to its own action', async () => {
  const onProject = vi.fn<() => void>()
  await render(undefined, undefined, {
    packing: false,
    groups: [
      {
        id: 'timeline',
        label: 'Timeline',
        actions: [{ id: 'xml', label: 'XML', onSelect: onProject }],
      },
    ],
  })
  expect(container.querySelectorAll('button')).toHaveLength(1)
  await openMenu()
  expect(
    [...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent),
  ).toEqual(['Local', 'XML'])
  await click('[role="group"][aria-label="Timeline"] [role="menuitem"]')
  expect(onProject).toHaveBeenCalledOnce()
  expect(resolutionField()).toBeNull()

  await vi.waitFor(() => expect(document.activeElement).toBe(container.querySelector('button')))
  await openMenu()
  await click('[role="menuitem"]')
  expect(resolutionField()).not.toBeNull()
  expect(onProject).toHaveBeenCalledOnce()
})

it('keeps the shared menu available to cancel project export while video export is disabled', async () => {
  const cancel = vi.fn<() => void>()
  await render(undefined, undefined, {
    packing: true,
    groups: [
      {
        id: 'cancel',
        actions: [{ id: 'cancel', label: 'Cancel project export', onSelect: cancel }],
      },
    ],
  })
  expect(container.querySelector('button')?.getAttribute('aria-busy')).toBe('true')
  await openMenu()
  const [local, cancelExport] = document.querySelectorAll<HTMLElement>('[role="menuitem"]')
  expect(local.getAttribute('aria-disabled')).toBe('true')
  await act(async () => cancelExport.click())
  expect(cancel).toHaveBeenCalledOnce()
})

it('passes the chosen file name, WebM, frame rate and audio setting together', async () => {
  await render(720)
  await click('[aria-label="Export"]')
  const input = document.querySelector<HTMLInputElement>('[aria-label="File name"]')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
      input,
      ' Reel/1.mov ',
    )
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  for (const [label, value] of [
    ['Format', 'WebM'],
    ['Frame rate (fps)', '25 fps'],
    ['Audio', 'No audio'],
  ]) {
    await act(async () => {
      document
        .querySelector('[aria-label="' + label + '"]')!
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    })
    const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (el) => el.textContent === value,
    )!
    await act(async () => option.click())
  }
  await act(async () =>
    [...document.querySelectorAll('button')].find((b) => b.textContent === 'Confirm')!.click(),
  )
  expect(onExport).toHaveBeenCalledWith('local', {
    resolution: 720,
    format: 'webm',
    frameRate: 25,
    mute: true,
    fileName: 'Reel-1',
  })
})
