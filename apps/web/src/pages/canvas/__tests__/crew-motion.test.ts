import { describe, expect, it } from 'vitest'
import { createMovement } from '../components/crew/motion'

const desktop = { width: 1260, height: 799 }
const phone = { width: 390, height: 844 }
const off = { entry: { x: 621, y: 741 } }
const panel = { ...off, anchor: { x: 999, y: 560 } }

describe('canvas crew', () => {
  it('appears from the meeting control, greets, claps and leaves no idle characters', () => {
    const crew = createMovement(desktop)
    const idle = crew.sample(0, false, [], off)
    expect(idle.active).toBe(false)
    expect(idle.poses.every((p) => p.opacity === 0)).toBe(true)
    crew.sample(0, false, [], panel)
    const running = crew.sample(0.53, false, [], panel)
    expect(running.abovePanel).toBe(true)
    running.poses.forEach((actor) => {
      expect(actor.run).toBeGreaterThan(0)
      expect(actor.x).toBeGreaterThan(off.entry.x)
      expect(actor.ready).toBe(0)
    })
    const row = crew.sample(2, false, [], panel)
    expect(row.greeting).toBeGreaterThan(0)
    expect(row.poses.map((p) => p.y)).toEqual([560, 560, 560])
    expect(row.poses[1].x).toBe(999)
    expect(row.poses[0].x).toBeLessThan(row.poses[1].x)
    expect(row.poses[1].x).toBeLessThan(row.poses[2].x)
    crew.sample(3, false, [], off)
    expect(crew.sample(3.22, false, [], off).poses).toEqual(row.poses)
    expect(crew.sample(3.22, false, [], off).clapTime).toBeCloseTo(0.22)
    expect(crew.sample(4, false, [], off).poses.every((p) => p.run > 0)).toBe(true)
    const done = crew.sample(6, false, [], off)
    expect(done.poses).toEqual(idle.poses)
    expect(done.active).toBe(false)
    expect(done.abovePanel).toBe(false)
  })
  it('reverses from the last rendered pose even after multiple interruptions', () => {
    const crew = createMovement(desktop)
    let current: typeof off = panel
    crew.sample(0, false, [], current)
    for (const now of [0.51, 0.73, 1.24]) {
      const before = crew.sample(now, false, [], current).poses
      current = current === off ? panel : off
      const after = crew.sample(now, false, [], current)
      expect(after.poses).toEqual(before)
      expect(after.clapTime).toBe(Infinity)
    }
    expect(crew.sample(4, false, [], off).poses.every((p) => !p.opacity)).toBe(true)
  })
  it('follows the actual input when dragging, resizing or adding lines to the prompt', () => {
    const crew = createMovement(desktop)
    crew.sample(0, false, [], panel)
    crew.resize(phone)
    const moved = { entry: { x: 269, y: 796 }, anchor: { x: 195, y: 494 } }
    const row = crew.sample(3, false, [], moved).poses
    expect(row.every((p) => p.y === 494 && p.x > p.unit && p.x + p.unit < phone.width)).toBe(true)
    expect(row[1].x - row[0].x).toBeCloseTo(row[2].x - row[1].x)
    crew.resize(desktop)
    expect(crew.sample(3.1, false, [], panel).poses[1]).toMatchObject({ ...panel.anchor, run: 0 })
  })
  it('settles immediately with reduced motion and does not replay when re-enabled', () => {
    const crew = createMovement(phone)
    const home = crew.sample(0, true, [], off).poses
    const row = crew.sample(1, true, [], panel)
    expect(row.poses.every((p) => !p.run && p.ready === 1)).toBe(true)
    expect(row.greeting).toBe(0)
    expect(crew.sample(1.1, false, [], panel).poses).toEqual(row.poses)
    const back = crew.sample(2, true, [], off)
    expect(back.poses).toEqual(home)
    expect(back.clapTime).toBe(Infinity)
  })
})
