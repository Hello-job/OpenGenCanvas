import { create } from 'zustand'

const preferenceKey = 'opengencanvas:platform-sidebar:open'

export const usePlatformSidebarStore = create<{
  open: boolean
  setOpen: (open: boolean) => void
}>((set) => ({
  open: true,
  setOpen(open) {
    set({ open })
    try {
      localStorage.setItem(preferenceKey, String(open))
    } catch {
      // The session still supports toggling when browser storage is unavailable.
    }
  },
}))

export function syncPlatformSidebarPreference() {
  function read() {
    try {
      usePlatformSidebarStore.setState({ open: localStorage.getItem(preferenceKey) !== 'false' })
    } catch {
      // Preserve the current in-memory preference.
    }
  }
  read()
  function sync(event: StorageEvent) {
    if (event.key === preferenceKey || event.key === null) read()
  }
  window.addEventListener('storage', sync)
  return () => window.removeEventListener('storage', sync)
}
