import { createStore } from 'zustand/vanilla'
import type { CanvasCursor, CanvasCursorInput } from '@/types/canvas'

export type RemoteCursor = CanvasCursor & { receivedAt: number }
export const createCanvasCursorStore = () =>
  createStore(() => ({
    position: null as CanvasCursorInput['position'],
    remote: {} as Record<string, RemoteCursor>,
  }))
export type CanvasCursorStore = ReturnType<typeof createCanvasCursorStore>

export function receiveCursor(store: CanvasCursorStore, value: unknown, ownSession: string) {
  if (!value || typeof value !== 'object' || !('type' in value) || value.type !== 'cursor')
    return false
  const cursor = value as CanvasCursor
  if (
    typeof cursor.sessionId !== 'string' ||
    cursor.sessionId === ownSession ||
    typeof cursor.userId !== 'string' ||
    typeof cursor.name !== 'string' ||
    !Number.isSafeInteger(cursor.sequence) ||
    !Number.isSafeInteger(cursor.generation) ||
    cursor.sequence < 1 ||
    cursor.generation < 1 ||
    (cursor.position !== null &&
      (!cursor.position ||
        !Number.isFinite(cursor.position.x) ||
        !Number.isFinite(cursor.position.y) ||
        Math.abs(cursor.position.x) > 1e7 ||
        Math.abs(cursor.position.y) > 1e7))
  )
    return true
  store.setState((state) => {
    const previous = state.remote[cursor.sessionId]
    if (
      previous &&
      (previous.generation > cursor.generation ||
        (previous.generation === cursor.generation && previous.sequence >= cursor.sequence))
    )
      return state
    return {
      remote: { ...state.remote, [cursor.sessionId]: { ...cursor, receivedAt: Date.now() } },
    }
  })
  return true
}

export function pruneCursors(store: CanvasCursorStore, sessions?: Set<string>) {
  const { remote } = store.getState()
  const entries = Object.entries(remote).filter(
    ([id, cursor]) => Date.now() - cursor.receivedAt < 12000 && (!sessions || sessions.has(id)),
  )
  if (entries.length !== Object.keys(remote).length)
    store.setState({ remote: Object.fromEntries(entries) })
}
