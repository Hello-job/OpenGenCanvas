export type ThemePreference = 'light' | 'dark' | 'system'
export type ResolvedTheme = 'light' | 'dark'

export const themeStorageKey = 'opengencanvas:theme'
export const themeChangeEvent = 'opengencanvas:theme-change'
export const systemThemeQuery = '(prefers-color-scheme: dark)'

export function themePreference(
  value: string | null | undefined,
  fallback: ThemePreference = 'system',
): ThemePreference {
  return value === 'light' || value === 'dark' || value === 'system' ? value : fallback
}

export function applyTheme(preference: ThemePreference) {
  const theme =
    preference === 'system'
      ? window.matchMedia(systemThemeQuery).matches
        ? 'dark'
        : 'light'
      : preference
  document.documentElement.dataset.themePreference = preference
  document.documentElement.dataset.theme = theme
  window.dispatchEvent(new Event(themeChangeEvent))
}

export function setTheme(preference: ThemePreference) {
  try {
    window.localStorage.setItem(themeStorageKey, preference)
  } catch {
    // Storage can be unavailable in private/embedded browsers; the current page still switches.
  }
  applyTheme(preference)
}

// Runs before the stylesheet paints, independently of hydration or account/API loading.
export function createThemeInitScript(fallback: ThemePreference = 'system') {
  return `(() => {
  let preference = '${fallback}'
  try {
    const saved = localStorage.getItem('${themeStorageKey}')
    if (saved === 'light' || saved === 'dark' || saved === 'system') preference = saved
  } catch {}
  const root = document.documentElement
  root.dataset.themePreference = preference
  root.dataset.theme = preference === 'system'
    ? (matchMedia('${systemThemeQuery}').matches ? 'dark' : 'light')
    : preference
})()`
}

export const themeInitScript = createThemeInitScript()
