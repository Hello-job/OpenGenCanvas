import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { LockKeyhole } from 'lucide-react'
import { useStore } from 'zustand'
import { useCanvasEditor, useCanvasNodeLock } from '@/pages/canvas/components/context'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { ErrorToast } from '@opengencanvas/ui/components/ui/toast-provider'
import { collaboratorColor } from '@/pages/canvas/editor/collaboration-colors'
import { UserAvatar } from '@opengencanvas/ui/components/auth/user-avatar'

function useLockColor(userId?: string) {
  const editor = useCanvasEditor()
  return useStore(editor.session, (state) =>
    userId ? collaboratorColor(userId, state.peers) : undefined,
  )
}

export function CanvasNodeLockBadge({ nodeId }: { nodeId: string }) {
  const lock = useCanvasNodeLock(nodeId)
  const color = useLockColor(lock?.userId)
  if (!lock) return null
  return (
    <Tooltip content={`${lock.name} 正在编辑`}>
      <span
        role="img"
        aria-label={`${lock.name} 正在编辑`}
        className="inline-flex h-6 max-w-[50%] shrink-0 items-center gap-1 rounded-full px-2 font-semibold text-black ring-1 ring-black/40"
        style={{ backgroundColor: color }}
      >
        <LockKeyhole className="size-3.5 shrink-0" />
        <span className="min-w-0 truncate text-sm">{lock.name.split('@')[0]}</span>
      </span>
    </Tooltip>
  )
}
export function CanvasNodeLockFrame({ nodeId }: { nodeId: string }) {
  const lock = useCanvasNodeLock(nodeId)
  const color = useLockColor(lock?.userId)
  if (!lock) return null
  return (
    <div
      aria-hidden="true"
      data-collaboration-lock={nodeId}
      className="pointer-events-none absolute inset-0 z-10 rounded-[inherit] border-3 ring-1 inset-ring-1 ring-black/40 inset-ring-black/40"
      style={{ borderColor: color }}
    />
  )
}
export function CanvasCollaborationPresence() {
  const editor = useCanvasEditor()
  const state = useStore(editor.session)
  if (!state.collaboration) return null
  const peers = [...new Map(state.peers.map((p) => [p.userId, p])).values()]
  return (
    <>
      <div
        aria-label="画布在线成员"
        data-realtime={state.realtimeConnected ? 'connected' : 'reconnecting'}
        className="absolute top-4 right-4 z-10 flex h-10 items-center gap-1 rounded-[var(--radius-navigation)] border border-border bg-surface-dim px-2 text-sm max-sm:top-16"
      >
        {!state.realtimeConnected && (
          <Tooltip content="正在重新连接">
            <span role="status" aria-label="正在重新连接">
              <Spinner aria-hidden />
            </span>
          </Tooltip>
        )}
        {peers.slice(0, 5).map((peer) => (
          <Tooltip key={peer.userId} content={peer.name}>
            <span
              role="img"
              aria-label={peer.name}
              className="relative grid size-8 place-items-center rounded-full border-2 bg-contrast/5 ring-1 ring-black/40"
              style={{ borderColor: collaboratorColor(peer.userId, state.peers) }}
            >
              <UserAvatar
                userId={peer.userId}
                name={peer.name}
                className="size-7"
                aria-hidden="true"
              />
              <span
                aria-hidden="true"
                className="absolute -right-0.5 -bottom-0.5 size-2 rounded-full ring-2 ring-panel"
                style={{ backgroundColor: collaboratorColor(peer.userId, state.peers) }}
              />
            </span>
          </Tooltip>
        ))}
        {peers.length > 5 && <span className="px-1">+{peers.length - 5}</span>}
      </div>
      <ErrorToast
        message={state.collaborationError}
        onDismiss={() => editor.session.setState({ collaborationError: '' })}
      />
    </>
  )
}
