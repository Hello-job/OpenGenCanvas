// Read only the namespace used by clients predating the rename.
export const previousStoragePrefix = 'openmera'

export function migrateBrowserStorage() {
  for (const area of ['localStorage', 'sessionStorage'] as const) {
    try {
      const storage = window[area]
      for (const key of Object.keys(storage)) {
        if (
          !key.startsWith(previousStoragePrefix + ':') &&
          !key.startsWith(previousStoragePrefix + '.')
        )
          continue
        const target = 'opengencanvas' + key.slice(previousStoragePrefix.length)
        const value = storage.getItem(key)
        if (value === null) continue
        // Never replace a more recent preference, draft pointer or request ID.
        if (storage.getItem(target) === null) storage.setItem(target, value)
        storage.removeItem(key)
      }
    } catch {
      // Browsers may disable storage or reject writes. The original remains for a later retry.
    }
  }
}
