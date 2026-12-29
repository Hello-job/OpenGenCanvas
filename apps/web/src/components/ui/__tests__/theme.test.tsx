// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ThemeSync } from '@opengencanvas/ui/components/theme-sync'
import { useTheme } from '@opengencanvas/ui/hooks/use-theme'
import {
  setTheme,
  themeInitScript,
  themeStorageKey,
  createThemeInitScript,
  type ThemePreference,
} from '@opengencanvas/ui/lib/theme'

let root: Root
let host: HTMLDivElement
let dark = false
let systemChanged: (() => void) | undefined
let removeSystemListener: ReturnType<typeof vi.fn>

function Probe() {
  const { preference, resolved } = useTheme()
  return (
    <output>
      {preference}:{resolved}
    </output>
  )
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  dark = false
  systemChanged = undefined
  removeSystemListener = vi.fn<() => void>()
  window.localStorage.clear()
  delete document.documentElement.dataset.theme
  delete document.documentElement.dataset.themePreference
  vi.stubGlobal('matchMedia', () => ({
    get matches() {
      return dark
    },
    addEventListener: (_event: string, listener: () => void) => {
      systemChanged = listener
    },
    removeEventListener: removeSystemListener,
  }))
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function initialize() {
  // Exercise the actual inline script sent by the root route, before React mounts.
  window.eval(themeInitScript)
}

async function mount(defaultPreference: ThemePreference = 'system') {
  await act(async () =>
    root.render(
      <>
        <ThemeSync defaultPreference={defaultPreference} />
        <Probe />
      </>,
    ),
  )
}

it('applies the saved theme before hydration and restores it on refresh', async () => {
  dark = true
  window.localStorage.setItem(themeStorageKey, 'light')
  initialize()
  expect(document.documentElement.dataset.theme).toBe('light')
  await mount()
  expect(host.textContent).toBe('light:light')
  await act(async () => setTheme('dark'))
  expect(window.localStorage.getItem(themeStorageKey)).toBe('dark')
  initialize()
  expect(document.documentElement.dataset.theme).toBe('dark')
})

it('restores the saved preference when the document shell remounts', async () => {
  window.localStorage.setItem(themeStorageKey, 'light')
  await mount()
  expect(host.textContent).toBe('light:light')
})

it('tracks system changes only while the system option is selected', async () => {
  window.localStorage.setItem(themeStorageKey, 'invalid')
  initialize()
  await mount()
  expect(host.textContent).toBe('system:light')
  dark = true
  await act(async () => systemChanged?.())
  expect(host.textContent).toBe('system:dark')
  await act(async () => setTheme('light'))
  await act(async () => systemChanged?.())
  expect(host.textContent).toBe('light:light')
})

it('keeps working when browser storage is blocked', async () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked')
  })
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('blocked')
  })
  initialize()
  await mount()
  await act(async () => setTheme('dark'))
  expect(host.textContent).toBe('dark:dark')
})

it('synchronizes another tab and resets to system when its preference is removed', async () => {
  initialize()
  await mount()
  await act(async () =>
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: themeStorageKey,
        newValue: 'dark',
        storageArea: window.localStorage,
      }),
    ),
  )
  expect(host.textContent).toBe('dark:dark')
  await act(async () =>
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: themeStorageKey,
        newValue: null,
        storageArea: window.localStorage,
      }),
    ),
  )
  expect(host.textContent).toBe('system:light')
  await act(async () => root.unmount())
  expect(removeSystemListener).toHaveBeenCalledWith('change', systemChanged)
  root = createRoot(host)
})

it('uses the admin light default before and after hydration even with a dark system', async () => {
  dark = true
  window.eval(createThemeInitScript('light'))
  expect(document.documentElement.dataset.theme).toBe('light')
  await mount('light')
  expect(host.textContent).toBe('light:light')
  await act(async () => systemChanged?.())
  expect(host.textContent).toBe('light:light')
})

it('keeps an explicit system preference when the application default is light', async () => {
  dark = true
  window.localStorage.setItem(themeStorageKey, 'system')
  window.eval(createThemeInitScript('light'))
  await mount('light')
  expect(host.textContent).toBe('system:dark')
  dark = false
  await act(async () => systemChanged?.())
  expect(host.textContent).toBe('system:light')
})
