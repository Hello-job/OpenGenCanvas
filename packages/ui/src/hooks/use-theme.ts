import { useSyncExternalStore } from 'react'
import {
  setTheme,
  themeChangeEvent,
  themePreference,
  type ResolvedTheme,
} from '@opengencanvas/ui/lib/theme'

function subscribe(callback: () => void) {
  window.addEventListener(themeChangeEvent, callback)
  return () => window.removeEventListener(themeChangeEvent, callback)
}

function snapshot() {
  const { themePreference: preference, theme } = document.documentElement.dataset
  return `${themePreference(preference)}:${theme === 'light' ? 'light' : 'dark'}`
}

const serverSnapshot = () => 'system:dark'

export function useTheme() {
  const value = useSyncExternalStore(subscribe, snapshot, serverSnapshot)
  const [preference, resolved] = value.split(':')
  return {
    preference: themePreference(preference),
    resolved: resolved as ResolvedTheme,
    setTheme,
  }
}
