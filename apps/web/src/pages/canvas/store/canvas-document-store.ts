import { createStore } from 'zustand/vanilla'
import type { CanvasDocument } from '@/pages/canvas/editor/document'
import type { CanvasSnapshot } from '@/types/canvas'

export type DocumentState = CanvasDocument & {
  name: string
  viewport: CanvasSnapshot['viewport']
  past: CanvasDocument[]
  future: CanvasDocument[]
}

// History and document are published together. Session and remote data never enter snapshots.
export function createCanvasDocumentStore() {
  return createStore<DocumentState>(() => ({
    nodes: [],
    edges: [],
    name: '未命名画布',
    viewport: { x: 0, y: 0, zoom: 1 },
    past: [],
    future: [],
  }))
}
