import { useViewport } from '@xyflow/react'
import { useStore } from 'zustand'
import { useCanvasEditor } from '@/pages/canvas/components/context'
import { collaboratorColor } from '@/pages/canvas/editor/collaboration-colors'

export function CanvasSharedCursors() {
  const editor = useCanvasEditor()
  const remote = useStore(editor.cursors, (state) => state.remote)
  const peers = useStore(editor.session, (state) => state.peers)
  const { x, y, zoom } = useViewport()
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
      {Object.values(remote).map((cursor) =>
        cursor.position ? (
          <div
            key={cursor.sessionId}
            data-collaboration-cursor={cursor.sessionId}
            className="absolute top-0 left-0 flex items-start drop-shadow-md"
            style={{
              color: collaboratorColor(cursor.userId, peers),
              transform: `translate(${cursor.position.x * zoom + x}px, ${cursor.position.y * zoom + y}px)`,
            }}
          >
            <svg
              className="size-5 shrink-0 stroke-black"
              viewBox="0 0 24 24"
              fill="currentColor"
              strokeWidth={1.5}
              strokeLinejoin="round"
            >
              <path d="M2.2 5.4C1.5 3.1 3.1 1.5 5.4 2.2L20 7.2C22.4 8 22.3 11.2 19.9 11.9L14.9 13.4Q13.75 13.75 13.4 14.9L11.9 19.9C11.2 22.3 8 22.4 7.2 20Z" />
            </svg>
            <span className="mt-4 max-w-48 rounded-lg bg-current px-2.5 py-1 ring-1 ring-black/40">
              <span className="block truncate text-sm font-semibold text-black">
                {cursor.name.split('@')[0]}
              </span>
            </span>
          </div>
        ) : null,
      )}
    </div>
  )
}
