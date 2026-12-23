import { createStore } from 'zustand/vanilla'
import type { CanvasCollaborator, CanvasNodeLock } from '@/types/canvas'

export function createCanvasSessionStore() {
  return createStore(() => ({
    collaboration: false,
    collaborationSession: '',
    locks: [] as CanvasNodeLock[],
    peers: [] as CanvasCollaborator[],
    collaborationReady: false,
    realtimeConnected: false,
    collaborationError: '',
    knownNodeIds: [] as string[],
    scopeId: undefined as string | undefined,
    canEdit: false,
    selectedId: null as string | null,
    selectedIds: [] as string[],
    writable: true,
    hydration: 0,
  }))
}
