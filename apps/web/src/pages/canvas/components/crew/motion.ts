import { createAssignments, workPosition, type PaintFrame, type BrushContact } from './painting'

const { min, max, sin, PI } = Math
const clamp = (n: number, lo = 0, hi = 1) => min(hi, max(lo, n))
const blend = (a: number, b: number, t: number) => a + (b - a) * t
export function ease(start: number, end: number, value: number) {
  const t = clamp((value - start) / (end - start))
  return t * t * (3 - 2 * t)
}

export interface StageSize {
  width: number
  height: number
}

export type Pose = ReturnType<typeof station> & { paint?: BrushContact; shot?: PaintFrame }

type Point = { x: number; y: number }
export interface CrewLayout {
  entry: Point
  anchor?: Point
}

// Screen coordinates are at the soles. Off duty, the actors are invisible.
export function station(id: number, { entry, anchor }: CrewLayout, { width, height }: StageSize) {
  const unit =
    0.68 * min(anchor ? 38 : 31, width * (anchor ? 0.075 : 0.061), height * (anchor ? 0.05 : 0.041))
  return {
    x: anchor ? anchor.x + (id - 1) * unit * 2.12 : entry.x + (id - 1) * unit,
    y: anchor?.y ?? entry.y,
    unit,
    opacity: anchor ? 1 : 0,
    yaw: (1 - id) * 0.19,
    phase: 0,
    run: 0,
    press: 0,
    hop: 0,
    ready: 1,
  }
}

function route(id: number, from: Pose, to: Pose, meeting: boolean, clap: boolean) {
  const distance = Math.hypot(to.x - from.x, to.y - from.y)
  const seconds = clamp(0.45 + distance / (Math.max(18, to.unit) * 24), 0.48, 1.55)
  const delay = (clap ? 0.38 : 0) + (meeting ? [0.06, 0.15, 0] : [0.035, 0.13, 0])[id]
  return { from, to, seconds, delay, id, meeting, distance }
}

function travel(path: ReturnType<typeof route>, elapsed: number): Pose {
  const { from: a, to: b, seconds, delay, id, meeting, distance } = path
  const p = clamp((elapsed - delay) / seconds)
  if (p <= 0) return a.paint ? { ...a, paint: undefined } : a
  if (p >= 1 || distance < 0.5) return b
  const progress = blend(ease(0, 1, p), p, 0.235)
  const launch = ease(0, 0.19, p)
  const land = ease(0.77, 0.99, p)
  const unit = blend(a.unit, b.unit, progress)
  const strength = clamp(distance / (unit * 3))
  const mostlyVertical = Math.abs(b.x - a.x) < unit
  const facing = (mostlyVertical ? 0.35 : Math.sign(b.x - a.x) * 1.27) * strength
  const air = sin(PI * ease(0.035, 0.965, p))
  const arc =
    air * min(distance * 0.23, unit * (meeting ? [1.75, 1.1, 0.78] : [0.92, 1.83, 1.27])[id])
  const strides = clamp(distance / (unit * 2.83), seconds * 1.95, seconds * 3.33)
  return {
    x: blend(a.x, b.x, progress) + (mostlyVertical ? air * unit * strength * 0.7 : 0),
    y: blend(a.y, b.y, progress) - arc,
    unit,
    opacity: blend(a.opacity, b.opacity, b.opacity ? launch : ease(0.52, 0.98, p)),
    yaw: blend(blend(a.yaw, facing, launch), b.yaw, land),
    phase: a.phase + 2 * PI * strides * progress,
    run: blend(a.run, strength, launch) * (1 - land),
    hop: blend(a.hop, 0.21 * strength * air, launch),
    press:
      a.press * (1 - launch) +
      strength *
        (0.132 * sin(PI * clamp(p / 0.106)) + 0.116 * sin(PI * clamp((p - 0.875) / 0.122))),
    ready: a.ready * (1 - ease(0, 0.14, p)) + b.ready * ease(0.86, 1, p),
  }
}

// A change of destination starts at the last rendered pose, even mid-stride.
// The destination is remeasured during flight as the viewport and nodes move.
export function createMovement(initial: StageSize) {
  let size = initial
  let meeting = false
  let poses: Pose[] = []
  const assign = createAssignments()
  const routes = [0, 1, 2].map(() => ({
    key: 'home',
    path: null as ReturnType<typeof route> | null,
    start: 0,
    end: -Infinity,
  }))
  let meetingEnd = -Infinity,
    clapStart = -Infinity

  function update(now: number, reduced: boolean, frames: PaintFrame[], layout: CrewLayout) {
    const jobs = assign(meeting || reduced ? [] : frames, now)
    poses = routes.map((state, id) => {
      const job = jobs[id]
      const key = meeting
        ? 'meeting'
        : job
          ? job.key + (job.status === 'processing' ? '/brush' : '/hold')
          : 'home'
      const rest = station(id, layout, size)
      if (reduced) {
        state.key = key
        state.path = null
        state.end = -Infinity
        return rest
      }
      const changed = state.key !== key
      const target: Pose = job
        ? workPosition(
            id,
            job,
            changed || job.status !== 'processing' ? 0 : Math.max(0, now - state.end),
            rest.unit,
          )
        : rest
      if (job && job.status !== 'processing') {
        // A queued request has an owner, but no image is being drawn yet.
        target.paint = undefined
        const { left, right, bottom } = job.viewport ?? {
          left: job.x,
          right: job.x + job.width,
          bottom: job.y + job.height,
        }
        target.x = (left + right) / 2
        target.y = bottom - target.unit * 0.4
        target.ready = 1
        target.yaw = id === 2 ? -0.42 : 0.42
      }
      if (changed) {
        const pose = poses[id]?.opacity ? poses[id] : station(id, { entry: layout.entry }, size)
        state.key = key
        state.path = route(id, pose, target, meeting, clapStart === now)
        state.start = now
        state.end = now + state.path.delay + state.path.seconds
        if (meeting) meetingEnd = Math.max(meetingEnd, state.end)
      }
      const path = state.path
      if (!path || now >= state.end) {
        state.path = null
        return target
      }
      if (now > state.start) path.to = target
      return travel(path, now - state.start)
    })
  }
  return {
    resize(next: StageSize) {
      for (const { path } of routes) {
        if (!path) continue
        path.from = {
          ...path.from,
          x: (path.from.x * next.width) / size.width,
          y: (path.from.y * next.height) / size.height,
        }
      }
      size = next
    },
    sample(now: number, reduced: boolean, frames: PaintFrame[], layout: CrewLayout) {
      if (meeting !== !!layout.anchor) {
        clapStart = meeting && now >= meetingEnd ? now : -Infinity
        meetingEnd = -Infinity
        meeting = !!layout.anchor
      }
      if (reduced) meetingEnd = clapStart = -Infinity
      update(now, reduced, frames, layout)
      return {
        poses,
        abovePanel: meeting || routes.some((r) => r.path?.from.ready && r.path.from.opacity),
        active: now < meetingEnd + 1.1 || routes.some((r) => r.path) || poses.some((p) => p.paint),
        greeting:
          meeting && now < meetingEnd + 1.05
            ? sin(PI * clamp((now - meetingEnd + 0.04) / 1.05))
            : 0,
        clapTime: now - clapStart,
      }
    },
  }
}
