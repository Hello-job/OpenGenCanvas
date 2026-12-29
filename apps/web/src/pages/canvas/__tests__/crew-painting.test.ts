import { describe, it, expect } from 'vitest'
import { createMovement, station } from '../components/crew/motion'
import { createAssignments, workPosition } from '../components/crew/painting'
import { paintTaskKey } from '../components/crew/targets'
import type { ImageTask } from '@opengencanvas/client/types/image-generation'
import { createCanvasEditor } from '../editor/editor'
import { builtinModels } from '@tests/fixtures/models'

const screen = { width: 1260, height: 800 }
const off = { entry: { x: 630, y: 746 } }
const meeting = { ...off, anchor: { x: 920, y: 572 } }
const frames = Array.from({ length: 9 }, (_, id) => ({
  key: 'n/' + id,
  status: 'processing' as const,
  role: (['cinematography', 'main', 'art_direction'] as const)[id % 3],
  ownerRunId: 'owner-' + (id % 3),
  x: 70 + (id % 3) * 346,
  y: 50 + Math.floor(id / 3) * 205,
  width: 300,
  height: 169,
}))

describe('crew image tasks', () => {
  it('only assigns live bound image jobs and skips cancellation, verification and terminal states', () => {
    const task = { id: 't', kind: 'image', status: 'processing' } as ImageTask
    expect(paintTaskKey(task, 'n')).toBe('n/t')
    for (const status of ['queued', 'submitting', 'saving'])
      expect(paintTaskKey({ ...task, status } as ImageTask, 'n')).toBe('n/t')
    for (const patch of [
      { kind: 'video' },
      { kind: 'audio' },
      { status: 'failed' },
      { status: 'succeeded' },
      { status: 'uncertain' },
      { mediaAction: { status: 'checking' } },
      { mediaAction: { status: 'queued' } },
    ]) {
      expect(paintTaskKey({ ...task, ...patch } as ImageTask, 'n')).toBeUndefined()
    }
    expect(paintTaskKey(undefined, 'n')).toBeUndefined()
  })
  it('keeps the assigned member on site but only paints while the provider is processing', () => {
    const crew = createMovement(screen)
    let now = 0
    for (const status of ['queued', 'submitting', 'processing', 'saving'] as const) {
      const job = { ...frames[0], status }
      crew.sample(now, false, [job], off)
      const pose = crew.sample(now + 2, false, [job], off).poses[0]
      expect(pose.shot?.status).toBe(status)
      expect(!!pose.paint).toBe(status === 'processing')
      now += 3
    }
  })
  it('tracks a single moving node and sheds the brush at once, including while in flight', () => {
    const crew = createMovement(screen)
    const jobs = [frames[0]]
    crew.sample(0, false, jobs, off)
    const active = crew.sample(2, false, jobs, off).poses
    expect(active.filter((p) => p.paint)).toHaveLength(1)
    const moved = crew.sample(2, false, [{ ...jobs[0], x: jobs[0].x + 64 }], off).poses
    expect(moved[0].x - active[0].x).toBeCloseTo(64)
    expect(crew.sample(2.01, false, [], off).poses.some((p) => p.paint)).toBe(false)
    crew.sample(2.1, false, jobs, off)
    crew.sample(2.35, false, [], off)
    expect(crew.sample(5, false, [], off).poses).toEqual(
      [0, 1, 2].map((id) => station(id, off, screen)),
    )
  })
  it('never borrows another agent for a busy department', () => {
    const choose = createAssignments()
    const shots = [frames[7], frames[4], frames[1]]
    const visited = new Set()
    for (const now of [0, 7, 14]) {
      const [camera, director, art] = choose(shots, now)
      expect(camera).toBeUndefined()
      expect(art).toBeUndefined()
      expect(director?.ownerRunId).toBe('owner-1')
      visited.add(director?.key)
    }
    expect(visited.size).toBe(3)
  })
  it('rotates over unattended nodes without duplicating painters or restarting unchanged work', () => {
    const choose = createAssignments()
    expect(choose(frames, 0)).toEqual(frames.slice(0, 3))
    expect(choose([...frames].reverse(), 1)).toEqual(frames.slice(0, 3))
    const visited = new Set<string>()
    for (let step = 0; step < 42; step++) {
      const paint = choose(frames, 2 + step).map((f) => f!.key)
      expect(new Set(paint).size).toBe(3)
      paint.forEach((key) => visited.add(key))
    }
    expect(visited.size).toBe(9)
    expect(choose(frames.slice(7), 45).filter(Boolean)).toHaveLength(2)
    expect(choose([], 46).filter(Boolean)).toHaveLength(0)
  })
  it('does not resume completed tasks after a meeting, including a full batch finishing together', () => {
    const crew = createMovement(screen)
    crew.sample(0, false, frames, off)
    expect(crew.sample(2, false, frames, off).poses.filter((p) => p.paint)).toHaveLength(3)
    expect(crew.sample(2, false, frames, meeting).poses.every((p) => !p.paint)).toBe(true)
    crew.sample(4, false, frames.slice(-2), meeting)
    crew.sample(4, false, frames.slice(-2), off)
    const jobs = crew
      .sample(7, false, frames.slice(-2), off)
      .poses.flatMap((p) => (p.paint ? [p.paint.frame.key] : []))
    expect(jobs).toEqual(['n/7', 'n/8'])
    expect(crew.sample(7.01, false, [], off).poses.every((p) => !p.paint)).toBe(true)
    expect(crew.sample(9, false, frames, off).poses.every((p) => !p.paint)).toBe(true)
    expect(crew.sample(12, true, frames, off).poses.every((p) => !p.paint && !p.run)).toBe(true)
  })
  it('keeps the tool and feet on the visible node region at multiple zoom levels', () => {
    for (const factor of [0.25, 0.5, 1, 3])
      for (const id of [0, 1, 2])
        for (let t = 0; t < 12; t += 0.1) {
          const width = frames[0].width * factor,
            height = frames[0].height * factor
          const frame = {
            ...frames[0],
            x: -200,
            y: 0,
            width: width + 200,
            height,
            viewport: { left: 0, right: width, top: 0, bottom: height },
          }
          const { x, y, paint } = workPosition(id, frame, t, 21)
          expect(Math.min(x, y, paint.tipX, paint.tipY)).toBeGreaterThan(0)
          expect(Math.max(x, paint.tipX)).toBeLessThan(width)
          expect(Math.max(y, paint.tipY)).toBeLessThan(height)
        }
  })
  it('commits all nine results on one real editor update independent of animation slots', () => {
    const editor = createCanvasEditor(builtinModels)
    const tasks = frames.map(({ x, y }) => {
      editor.commands.add('image', { x, y })
      const id = crypto.randomUUID(),
        nodeId = editor.read().selectedId!
      const task = {
        id,
        nodeId,
        kind: 'image',
        status: 'processing',
        progress: 0,
        updatedAt: '2026-01-01T00:00:00Z',
      } as ImageTask
      editor.images.acceptTask(nodeId, task)
      return {
        ...task,
        status: 'succeeded',
        progress: 100,
        updatedAt: '2026-01-01T00:00:01Z',
        result: { id, url: '/api/v1/image-assets/' + id, width: 640, height: 360 },
      } as ImageTask
    })
    editor.images.receiveTasks(tasks)
    expect(editor.read().nodes.map((node) => node.data.result?.id)).toEqual(
      tasks.map((task) => task.id),
    )
  })
})
