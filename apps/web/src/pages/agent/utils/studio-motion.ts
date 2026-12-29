import {
  isWorking,
  type Activity,
  type Handoff,
  type StudioFrame,
  type Worker,
} from './studio-activity'
export const stride = 108
export const contact = 1120
export type Point = { x: number; y: number }
export type Pose = Point & {
  face: 'north' | 'south' | 'east' | 'west'
  action: 'walk' | 'idle' | 'work' | 'give' | 'receive' | 'await' | 'coffee' | 'browse'
  time: number
  activity: Activity
}
export type Performer = { worker: Worker; pose: Pose; slot: number }
type Pass = Handoff & { second?: Handoff }
export type View = { people: Performer[]; pass?: Pass; clock: number }
export const desks = [24, 10, 38]
export const pages = (frame: StudioFrame) => Math.max(1, Math.ceil((frame.workers.length - 1) / 2))
export const roomMembers = (frame: StudioFrame, page: number) => [
  frame.workers[0],
  ...frame.workers.slice(1 + page * 2, 3 + page * 2),
]
type Meeting = Pass & { since?: number; left: string; middle: number }
type State = { pose: Pose; slot: number; resting?: number }
const rest = (slot: number) => ({ x: desks[slot] - 2, y: 22 })
const station = (slot: number) => ({ x: desks[slot] - 2, y: 16.25 })
function fresh(slot: number, activity: Activity): Pose {
  return { ...rest(slot), face: 'south', action: 'idle', time: 0, activity }
}

function step(p: Pose, goal: Point, ms: number, verticalFirst: boolean) {
  const dx = goal.x - p.x,
    dy = goal.y - p.y
  const vertical = dy !== 0 && (verticalFirst || dx === 0)
  const axis = vertical ? 'y' : 'x'
  const delta = vertical ? dy : dx
  if (!delta) return true
  p.face = vertical ? (dy > 0 ? 'south' : 'north') : dx > 0 ? 'east' : 'west'
  p[axis] = Math.abs(delta) <= ms / stride ? goal[axis] : p[axis] + (Math.sign(delta) * ms) / stride
  change(p, 'walk')
  return false
}
function change(p: Pose, action: Pose['action']) {
  if (p.action !== action) p.time = 0
  p.action = action
}
function allowed(frame: StudioFrame, h: Handoff) {
  return frame.handoffs.some(
    (event) => event.key === h.key && event.from === h.from && event.to === h.to,
  )
}

export function participating(pass: View['pass'], id: string) {
  return !!pass && (id === pass.from || id === pass.to || id === pass.second?.to)
}

// Keep breaks in each desk's clear aisle. They never increment the work count
// and a fresh task immediately interrupts the gesture at the current position.
function takeBreak(state: State, ms: number) {
  const { pose, slot } = state
  const home = rest(slot)
  const t = state.resting ?? 0
  const across = t >= 2200 && t < 5650
  const dir = slot === 2 ? -1 : 1
  const target = across ? { x: home.x + dir * 3, y: home.y } : home
  if (!step(pose, target, ms, false)) return
  state.resting = (t + ms) % (7700 + slot * 300)
  pose.face = dir > 0 ? 'east' : 'west'
  if (t >= 5650) {
    pose.face = 'south'
    change(pose, 'idle')
  } else {
    change(pose, across !== (slot === 1) ? 'browse' : 'coffee')
  }
}

// The clock controls gestures only. Work can last indefinitely, and only a
// newly observed receipt can put two people on the meeting path.
export function createStudioMotion() {
  let clock = 0,
    scope = '',
    baseline = true
  const states = new Map<string, State>()
  const seen = new Set<string>()
  let queue: Handoff[] = []
  let meeting: Meeting | undefined
  return (frame: StudioFrame, page: number, elapsed: number, still = false): View => {
    const people = roomMembers(frame, page)
    const next = frame.id + '/' + page
    if (scope !== next || frame.offline || still) {
      states.clear()
      seen.clear()
      queue = []
      meeting = undefined
      baseline = true
      scope = next
    }
    const ms = Math.min(100, Math.max(elapsed, 0))
    clock += ms
    const present = new Set(people.map((w) => w.id))
    for (const id of states.keys()) if (!present.has(id)) states.delete(id)
    for (const [slot, w] of people.entries()) {
      if (states.get(w.id)?.slot !== slot) states.set(w.id, { slot, pose: fresh(slot, w.activity) })
    }
    for (const h of frame.handoffs) {
      if (!baseline && !seen.has(h.key) && present.has(h.from) && present.has(h.to)) queue.push(h)
      seen.add(h.key)
    }
    baseline = frame.offline || still
    const valid = (h: Handoff) => present.has(h.from) && present.has(h.to) && allowed(frame, h)
    queue = queue.filter(valid)
    if (
      meeting &&
      (!valid(meeting) ||
        (meeting.second && !valid(meeting.second)) ||
        (meeting.since !== undefined && clock - meeting.since >= contact))
    )
      meeting = undefined
    if (!meeting && queue.length) {
      const h = queue.shift()!
      const a = desks[states.get(h.from)!.slot],
        b = desks[states.get(h.to)!.slot]
      meeting = { ...h, left: a < b ? h.from : h.to, middle: (a + b) / 2 - 1 }
    }
    // A second worker can start one stream update later. Join the briefing
    // until contact, then wait in the aisle instead of visiting a desk twice.
    if (
      meeting?.assignment &&
      !meeting.second &&
      meeting.since === undefined &&
      queue[0]?.assignment &&
      queue[0].from === meeting.from
    ) {
      meeting.second = queue.shift()
    }
    let ready = true
    const view = people.map((worker, slot) => {
      const state = states.get(worker.id)!
      const { pose: p } = state
      p.time += ms
      p.activity = worker.activity
      const busy = isWorking(worker.activity)
      const pending = queue.some((h) => h.assignment && h.to === worker.id)
      const waiting =
        worker.activity === 'waiting' ||
        worker.activity === 'idle' ||
        (slot > 0 && worker.activity === 'done' && isWorking(people[0].activity))
      if (!waiting || still || participating(meeting, worker.id)) state.resting = undefined
      if (still) {
        Object.assign(p, busy ? station(slot) : rest(slot), {
          action: busy ? 'work' : 'idle',
          face: busy ? 'east' : 'south',
        })
      } else if (meeting && participating(meeting, worker.id)) {
        const left = meeting.second ? slot === 1 : worker.id === meeting.left
        const goal = meeting.second
          ? { x: rest(0).x + [0, -5, 5][slot], y: 20 }
          : { x: meeting.middle + (left ? -2.5 : 2.5), y: 20 }
        if (!step(p, goal, ms, true)) ready = false
        else {
          p.face = meeting.second && slot === 0 ? 'south' : left ? 'east' : 'west'
          change(p, 'await')
        }
      } else if (pending) {
        p.face = slot === 1 ? 'east' : 'west'
        change(p, 'await')
      } else if (waiting) {
        takeBreak(state, ms)
      } else if (step(p, busy ? station(slot) : rest(slot), ms, false)) {
        p.face = busy ? 'east' : 'south'
        change(p, busy ? 'work' : 'idle')
      }
      return { worker, slot, pose: p }
    })
    if (meeting && ready) {
      meeting.since ??= clock
      for (const person of view) {
        if (!participating(meeting, person.worker.id)) continue
        person.pose.action = person.worker.id === meeting.from ? 'give' : 'receive'
        person.pose.time = clock - meeting.since
      }
    }
    return {
      people: view.map((p) => ({ ...p, pose: { ...p.pose } })),
      pass: meeting && { ...meeting },
      clock,
    }
  }
}
