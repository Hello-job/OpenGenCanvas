import {
  Component,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useStore } from 'zustand'
import { useCanvasEditor } from '@/pages/canvas/components/context'
import { canvasViewRegistry } from '@/pages/canvas/components/groups/registry'
import { ToolWorkspaceContext, ActiveToolWorkspaceContext } from './workspace-context'
import type { ToolWorkspaceOptions } from './workspace-context'
import { ErrorToast } from '@opengencanvas/ui/components/ui/toast-provider'
import { Spinner } from '@opengencanvas/ui/components/ui/spinner'

const workspaceDefinitions = canvasViewRegistry.list.flatMap((node) => node.workspaces ?? [])
const workspaces = new Map(workspaceDefinitions.map((workspace) => [workspace.id, workspace]))
if (workspaces.size !== workspaceDefinitions.length) throw new Error('Duplicate tool workspace')
class WorkspaceBoundary extends Component<
  { children: ReactNode; close: () => void },
  { failed: boolean }
> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? (
      <ErrorToast message="工具加载失败，请刷新页面后重试" onDismiss={this.props.close} />
    ) : (
      this.props.children
    )
  }
}
export function ToolWorkspaceHost({ children }: { children: ReactNode }) {
  const editor = useCanvasEditor()
  const selectedId = useStore(editor.session, (state) => state.selectedId)
  const pending = useRef(false)
  const [busy, setBusy] = useState(false)
  const [active, setActive] = useState<{
    id: string
    nodeId: string
    options?: ToolWorkspaceOptions
  } | null>(null)
  const open = useCallback(
    (id: string, sourceId: string, options?: ToolWorkspaceOptions) => {
      const workspace = workspaces.get(id)
      if (!workspace) throw new Error('工具未注册')
      if (pending.current) return
      const nodeId = workspace.resolveTarget?.(editor, sourceId) ?? sourceId
      editor.commands.select(nodeId)
      setActive((current) =>
        current?.id === id && current.nodeId === nodeId ? null : { id, nodeId, options },
      )
    },
    [editor],
  )
  const close = useCallback(() => {
    if (!pending.current) setActive(null)
  }, [])
  const onBusyChange = useCallback((value: boolean) => {
    pending.current = value
    setBusy(value)
  }, [])
  useEffect(() => {
    // Keep an in-flight save/submission mounted; dismiss once its protected operation settles.
    if (
      active &&
      !active.id.endsWith('.preview') &&
      selectedId !== active.nodeId &&
      !busy &&
      !pending.current
    )
      setActive(null)
  }, [active, selectedId, busy])
  const View = active ? workspaces.get(active.id)?.Component : undefined
  return (
    <ToolWorkspaceContext.Provider value={open}>
      <ActiveToolWorkspaceContext.Provider value={active ? { ...active, busy } : null}>
        {children}
        {active && View && (
          <WorkspaceBoundary key={`${active.id}:${active.nodeId}`} close={close}>
            <Suspense
              fallback={
                <Spinner
                  aria-label="正在载入工具"
                  className="fixed top-6 left-1/2 z-[100] -translate-x-1/2 text-sm"
                />
              }
            >
              <View
                nodeId={active.nodeId}
                options={active.options}
                onClose={close}
                onBusyChange={onBusyChange}
              />
            </Suspense>
          </WorkspaceBoundary>
        )}
      </ActiveToolWorkspaceContext.Provider>
    </ToolWorkspaceContext.Provider>
  )
}
