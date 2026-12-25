import { createStore } from 'zustand/vanilla'
import type { CanvasNode } from '../document'
import { isTimelineNode } from './timeline-node'

type Render = (
  signal: AbortSignal,
  progress: (value: number) => void,
) => Promise<(() => void) | void>
type Task = {
  hydration: number
  controller: AbortController
  progress: number
} & (
  | { status: 'running' }
  | { status: 'failed'; retry: () => void }
  | { status: 'completed'; download?: () => void }
)

// A render belongs to the canvas session, independent of the dialog and visible flow nodes.
export function createTimelineExports() {
  const store = createStore<{ tasks: ReadonlyMap<string, Task> }>(() => ({ tasks: new Map() }))
  const get = (id: string) => store.getState().tasks.get(id)
  function cancel(id: string) {
    const task = get(id)
    if (!task) return
    task.controller.abort()
    const tasks = new Map(store.getState().tasks)
    tasks.delete(id)
    store.setState({ tasks })
  }
  function synchronize(nodes: CanvasNode[], hydration: number, writable: (id: string) => boolean) {
    for (const [id, task] of store.getState().tasks) {
      if (
        hydration !== task.hydration ||
        !isTimelineNode(nodes.find((n) => n.id === id)) ||
        !writable(id)
      )
        cancel(id)
    }
  }
  async function start(id: string, hydration: number, render: Render) {
    if (get(id)?.status === 'running') return
    const controller = new AbortController()
    const { signal } = controller
    const update = (task: Task) => {
      if (signal.aborted) return
      store.setState(({ tasks }) => ({ tasks: new Map(tasks).set(id, task) }))
    }
    const progress = (value: number) =>
      update({
        hydration,
        controller,
        status: 'running',
        progress: Math.min(99, Math.max(0, Math.round(value))),
      })
    progress(0)
    try {
      const download = await render(signal, progress)
      update({
        hydration,
        controller,
        status: 'completed',
        progress: 100,
        download: download || undefined,
      })
    } catch {
      update({
        hydration,
        controller,
        status: 'failed',
        progress: 0,
        retry: () => {
          if (get(id)?.controller === controller) void start(id, hydration, render)
        },
      })
    }
  }
  function clear() {
    for (const task of store.getState().tasks.values()) task.controller.abort()
    store.setState({ tasks: new Map() })
  }
  return { store, start, cancel, clear, synchronize }
}
