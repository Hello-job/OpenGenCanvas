const shanghaiOffset = 8 * 60 * 60 * 1000

export function announcementDateInput(value: string | null) {
  return value ? new Date(Date.parse(value) + shanghaiOffset).toISOString().slice(0, 16) : ''
}

export function announcementInstant(value: string, saved: string | null) {
  // Preserve any seconds in a schedule originally set through the API.
  if (value === announcementDateInput(saved)) return saved
  return value ? new Date(`${value}+08:00`).toISOString() : null
}
