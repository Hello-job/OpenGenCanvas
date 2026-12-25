// 每次拖动或每个面板各持有一份快照，只有需要实时位置的组件订阅。
export function createTimelineDraft<T>(initial: T) {
  let value = initial
  const listeners = new Set<() => void>()
  return {
    getSnapshot: () => value,
    set(next: T) {
      value = next
      listeners.forEach((notify) => notify())
    },
    subscribe(notify: () => void) {
      listeners.add(notify)
      return () => listeners.delete(notify)
    },
  }
}

export type TimelineDraft<T> = ReturnType<typeof createTimelineDraft<T>>
export type TimelinePreview = TimelineDraft<{ skim?: number; scrub?: number }>
