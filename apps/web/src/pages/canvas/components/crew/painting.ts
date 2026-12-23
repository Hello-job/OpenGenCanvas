import { imageCrewRoles, type ImageCrewRole } from '@/pages/agent/utils/image-crew'

export interface PaintFrame {
  status: 'queued' | 'submitting' | 'processing' | 'saving'
  role: ImageCrewRole
  ownerRunId: string
  key: string
  x: number
  y: number
  width: number
  height: number
  viewport?: { left: number; top: number; right: number; bottom: number }
}

export const paints = [
  { side: 1, paint: '#489ee3', ink: '#164778', light: '#a6deff' },
  { side: 1, paint: '#eb533d', ink: '#99291c', light: '#ffb660' },
  { side: -1, paint: '#ffbd46', ink: '#b7611b', light: '#fff4b5' },
]

// Each rig visits only shots explicitly assigned to its own department.
export function createAssignments() {
  const visited = new Map<string, number>()
  const current = imageCrewRoles.map(() => '')
  let nextRotation = 0
  return (frames: PaintFrame[], now: number) => {
    const available = new Map(frames.map((f) => [f.key, f]))
    for (const key of visited.keys()) if (!available.has(key)) visited.delete(key)
    const slots = current.map((key, id) => {
      const frame = available.get(key)
      if (frame?.role !== imageCrewRoles[id]) return undefined
      available.delete(key)
      return frame
    })
    const waiting = Array.from(available.values()).sort(
      (a, b) => (visited.get(a.key) ?? -1) - (visited.get(b.key) ?? -1),
    )
    return slots.map((slot, id) => {
      let frame = slot
      const next = waiting.findIndex((f) => f.role === imageCrewRoles[id])
      if (
        next >= 0 &&
        (!slot || (now >= nextRotation && now - (visited.get(slot.key) ?? now) > 6))
      ) {
        frame = waiting[next]
        if (frame) visited.set(frame.key, now)
        nextRotation = now + 1.35
      }
      current[id] = frame?.key ?? ''
      return frame
    })
  }
}

export function workPosition(id: number, frame: PaintFrame, elapsed: number, baseUnit: number) {
  const x = frame.viewport?.left ?? frame.x
  const y = frame.viewport?.top ?? frame.y
  const width = (frame.viewport?.right ?? frame.x + frame.width) - x
  const height = (frame.viewport?.bottom ?? frame.y + frame.height) - y
  const unit = Math.min(baseUnit, width * 0.155, height * 0.24)
  const { side } = paints[id]
  const beat = elapsed * 6.5 + id
  // The brush sweeps back and forth in rows. A sweep never implies completion.
  const t = elapsed / (1.52 + id * 0.1)
  const across = (1 - Math.cos(Math.PI * t)) / 2
  const row = (1 - Math.cos((Math.PI * t) / 3)) / 2
  const margin = Math.max(2.8 * unit, width * 0.16)
  const offset = margin + (width - margin - unit * 0.7) * across
  const tipX = x + (side === 1 ? offset : width - offset)
  const tipY =
    y + 1.2 * unit + (height - 3.35 * unit) * (0.12 + 0.8 * row) + unit * 0.15 * Math.sin(beat)
  const reach = 1.44 + 0.14 * Math.sin(beat)
  const footX = tipX - side * unit * reach
  const footY = tipY + unit * (1.66 + 0.21 * Math.cos(beat))
  return {
    shot: frame,
    x: footX,
    y: footY,
    unit,
    opacity: 1,
    yaw: side * (1.4 + 0.1 * Math.cos(beat)),
    ready: 0,
    phase: 0,
    run: 0,
    hop: 0,
    press: 0,
    paint: { frame, tipX, tipY, side, beat },
  }
}

export type BrushContact = ReturnType<typeof workPosition>['paint']
