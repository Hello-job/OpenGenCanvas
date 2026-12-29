import { useEffect } from 'react'
import {
  applyTheme,
  type ThemePreference,
  systemThemeQuery,
  themePreference,
  themeStorageKey,
} from '@opengencanvas/ui/lib/theme'

export function ThemeSync({
  defaultPreference = 'system',
}: {
  defaultPreference?: ThemePreference
}) {
  useEffect(() => {
    const media = window.matchMedia(systemThemeQuery)
    let preference = themePreference(
      document.documentElement.dataset.themePreference,
      defaultPreference,
    )
    try {
      preference = themePreference(window.localStorage.getItem(themeStorageKey), defaultPreference)
    } catch {
      // Keep the first-paint preference when storage is unavailable.
    }
    const syncSystem = () => {
      if (document.documentElement.dataset.themePreference === 'system') applyTheme('system')
    }
    const syncStorage = (event: StorageEvent) => {
      if (
        event.storageArea === window.localStorage &&
        (event.key === themeStorageKey || event.key === null)
      )
        applyTheme(themePreference(event.newValue, defaultPreference))
    }
    applyTheme(preference)
    media.addEventListener('change', syncSystem)
    window.addEventListener('storage', syncStorage)
    return () => {
      media.removeEventListener('change', syncSystem)
      window.removeEventListener('storage', syncStorage)
    }
  }, [defaultPreference])
  return null
}
