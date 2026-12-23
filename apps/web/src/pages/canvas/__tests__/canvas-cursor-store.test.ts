import { afterEach, expect, it, vi } from 'vitest'
import {
  createCanvasCursorStore,
  pruneCursors,
  receiveCursor,
} from '@/pages/canvas/store/canvas-cursor-store'

afterEach(() => vi.useRealTimers())
const cursor = {
  type: 'cursor',
  userId: 'member',
  sessionId: 'other-page',
  generation: 1,
  sequence: 1,
  name: 'member@example.test',
  position: { x: 120, y: -80 },
}

it('ignores own cursors and out-of-order moves, including moves after a leave', () => {
  const store = createCanvasCursorStore()
  receiveCursor(store, { ...cursor, sessionId: 'self' }, 'self')
  expect(store.getState().remote).toEqual({})
  receiveCursor(store, cursor, 'self')
  receiveCursor(store, { ...cursor, sequence: 3, position: null }, 'self')
  receiveCursor(store, { ...cursor, sequence: 2 }, 'self')
  expect(store.getState().remote['other-page'].position).toBeNull()
  receiveCursor(store, { ...cursor, generation: 2 }, 'self')
  expect(store.getState().remote['other-page'].position).toEqual({ x: 120, y: -80 })
})

it('expires lost connections and removes revoked peers without touching local cursor state', () => {
  vi.useFakeTimers()
  const store = createCanvasCursorStore()
  store.setState({ position: { x: 1, y: 2 } })
  receiveCursor(store, cursor, 'self')
  pruneCursors(store, new Set())
  expect(store.getState().remote).toEqual({})
  receiveCursor(store, cursor, 'self')
  vi.advanceTimersByTime(12000)
  pruneCursors(store)
  expect(store.getState().remote).toEqual({})
  expect(store.getState().position).toEqual({ x: 1, y: 2 })
})
