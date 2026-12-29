import { placeEditorCardByNode } from '../editor/image/result-position'
import { editorCardSize } from '../editor/editor-card'
import { SelectionRegion } from './selection-region'
import { SelectionToolbar } from './selection-toolbar'
import { MEDIA_UPLOAD_ACCEPT } from '@/pages/canvas/editor/media/files'
import { useCanvasMediaUpload } from '@/pages/canvas/hooks/use-canvas-media-upload'
import { NodeUploadContext } from './node-media-actions'
import { ImageUploadStatus } from './image-upload-status'
import { useToolWorkspace } from './tools/workspace-context'
import { toolRegistry } from './tools/builtins'
import type { ToolContext } from '@/pages/canvas/editor/tool-registry'
import { useShallow } from 'zustand/react/shallow'
import { useCanvasFlow } from '@/pages/canvas/hooks/use-canvas-flow'
import { createEdgeProjection, type FlowNode } from '@/pages/canvas/editor/flow-projection'
import { canvasViewRegistry } from './groups/registry'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useStore } from 'zustand'
import {
  Background,
  MiniMap,
  Position,
  ReactFlow,
  useReactFlow,
  useStoreApi,
  getBezierPath,
} from '@xyflow/react'
import { canConnect, connectionSources } from '@/pages/canvas/editor/document'
import type { AddNode } from './add-node-menu'
import { useCanvasClipboard } from '@/pages/canvas/hooks/use-canvas-clipboard'
import type { MenuPosition } from './context-menu'
import { canvasGrid, canvasMaxZoom, canvasMinZoom } from '@/constants/canvas'
import { useCanvasZoom } from '@/pages/canvas/hooks/use-canvas-zoom'
import { CanvasViewControls } from './canvas-view-controls'
import { CanvasToolbar } from './canvas-toolbar'
import { CrewLayer, useCanvasCrew } from './crew/canvas-crew'
import { AgentPaintProvider } from './crew/targets'
import { CanvasMeetingContext } from '@/pages/agent/components/canvas/canvas-meeting'
import { CanvasMenus } from './canvas-menus'
import { CanvasSaveControls } from './save-controls'
import { CanvasCollaborationPresence } from './collaboration-status'
import { CanvasSharedCursors } from '@/pages/canvas/components/shared-cursors'
import { useCanvasCursor } from '@/pages/canvas/hooks/use-canvas-cursor'
import { CanvasAgentConnectLauncher } from './agent-connect-launcher'
import { useCanvasEditor, OutputContext, ReferenceFocusContext } from './context'
import { CanvasNodeView } from './canvas-node'
import { type NavigationTool } from './navigation-tool'
import { FlowEdge, FlowConnection, FlowingPath } from './flow-edge'
import { useTheme } from '@opengencanvas/ui/hooks/use-theme'

const nodeTypes = Object.fromEntries(
  canvasViewRegistry.list.map((node) => [node.type, CanvasNodeView]),
)
const edgeTypes = { flowing: FlowEdge }

export function CanvasEditor({ agentControl }: { agentControl?: ReactNode }) {
  const editor = useCanvasEditor()
  useEffect(() => editor.timelineExports.clear, [editor])
  const crew = useCanvasCrew(!!agentControl)
  return (
    <AgentPaintProvider targets={crew.visible ? crew.targets : null}>
      <CanvasSurface agentControl={agentControl} crew={crew} />
    </AgentPaintProvider>
  )
}

function CanvasSurface({
  agentControl,
  crew,
}: {
  agentControl?: ReactNode
  crew: ReturnType<typeof useCanvasCrew>
}) {
  const { resolved: theme } = useTheme()
  const store = useCanvasEditor()
  const scopeId = useStore(store.session, (s) => s.scopeId)
  const { inputRef: uploadInputRef, jobs: uploadJobs, ...uploads } = useCanvasMediaUpload()
  const [draggingFiles, setDraggingFiles] = useState(false)
  const openWorkspace = useToolWorkspace()
  const { nodes, onNodesChange, finishDrag } = useCanvasFlow(store)
  useStore(
    store.session,
    useShallow((s) => [s.selectedId, s.selectedIds, s.writable]),
  )
  const [documentEdges] = useStore(
    store.document,
    useShallow((s) => [s.edges, s.past.length > 0, s.future.length > 0] as const),
  )
  const state = { ...store.read(), ...store.commands }
  const [projectEdges] = useState(createEdgeProjection)
  const flow = useReactFlow()
  const zoomActions = useCanvasZoom()
  const [minimap, setMinimap] = useState(false)
  const [edgesHidden, setEdgesHidden] = useState(false)
  const [snapToGrid, setSnapToGrid] = useState(false)
  const flowStore = useStoreApi()
  const connectionCanceled = useRef(false)
  const addTrigger = useRef<HTMLButtonElement>(null)
  const menuLeaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const keepAddMenu = () => {
    if (menuLeaveTimer.current) clearTimeout(menuLeaveTimer.current)
  }
  useEffect(
    () => () => {
      if (menuLeaveTimer.current) clearTimeout(menuLeaveTimer.current)
    },
    [],
  )
  const [menu, setMenu] = useState<
    | (MenuPosition & {
        creationPoint?: { x: number; y: number }
        creationAnchor?: 'left-center' | 'right-center'
      })
    | null
  >(null)
  const [selectedEdges, setSelectedEdges] = useState<string[]>([])
  const [hoveredEdge, setHoveredEdge] = useState<string | null>(null)
  const [focusedNode, setFocusedNode] = useState<string | null>(null)
  const [focusedEdge, setFocusedEdge] = useState<string | null>(null)
  const trackFocus = (target: EventTarget | null) => {
    const element = target instanceof Element ? target : null
    setFocusedNode(element?.closest('.react-flow__node')?.getAttribute('data-id') ?? null)
    setFocusedEdge(element?.closest('.react-flow__edge')?.getAttribute('data-id') ?? null)
  }
  const [notice, setNotice] = useState('')
  const [navigationTool, setNavigationTool] = useState<NavigationTool>('move')
  useEffect(() => {
    try {
      if (localStorage.getItem('opengencanvas:canvas-navigation-tool') === 'hand')
        setNavigationTool('hand')
    } catch {
      // Browser preferences are optional when storage is unavailable.
    }
  }, [])
  const changeNavigationTool = (tool: NavigationTool) => {
    setNavigationTool(tool)
    if (tool === 'hand') {
      store.commands.select(null)
      setSelectedEdges([])
    }
    try {
      localStorage.setItem('opengencanvas:canvas-navigation-tool', tool)
    } catch {
      // Keep the selected tool for this page when storage is unavailable.
    }
    close()
  }
  const pointer = useRef({ x: 0, y: 0 })
  const connectStart = useRef({ x: 0, y: 0 })
  const root = useRef<HTMLElement>(null)
  useCanvasCursor(root)
  const [mod, setMod] = useState('Ctrl')
  useEffect(() => {
    setMod(/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl')
  }, [])
  useEffect(() => {
    if (notice) {
      const timer = setTimeout(() => setNotice(''), 2200)
      return () => clearTimeout(timer)
    }
  }, [notice])
  const close = useCallback(() => setMenu(null), [])
  const leaveAddMenu = () => {
    keepAddMenu()
    menuLeaveTimer.current = setTimeout(() => {
      setMenu((current) => (current?.toolbar ? null : current))
    }, 240)
  }
  const openToolbarMenu = (keyboard = false) => {
    if (!store.read().writable || flowStore.getState().connection.inProgress) return
    keepAddMenu()
    const rect = addTrigger.current?.getBoundingClientRect()
    if (!rect) return
    setMenu((current) =>
      current?.toolbar
        ? { ...current, focusOnOpen: current.focusOnOpen || keyboard }
        : {
            x: rect.left,
            y: rect.top - 8,
            kind: 'add',
            toolbar: true,
            focusOnOpen: keyboard,
            creationPoint: flow.screenToFlowPosition({
              x: window.innerWidth / 2 - 240,
              y: Math.max(70, (window.innerHeight - 540) / 2),
            }),
          },
    )
  }
  const edges = useMemo(
    () =>
      projectEdges(
        documentEdges,
        selectedEdges,
        [state.selectedId, focusedNode],
        [focusedEdge, hoveredEdge],
      ),
    [
      projectEdges,
      documentEdges,
      state.selectedId,
      selectedEdges,
      focusedNode,
      focusedEdge,
      hoveredEdge,
    ],
  )
  const creationPoint = () =>
    menu?.creationPoint ??
    flow.screenToFlowPosition(
      menu ?? { x: window.innerWidth / 2 - 240, y: Math.max(70, (window.innerHeight - 540) / 2) },
    )
  function editorCardPosition() {
    // A dropped wire or a click on empty canvas has an explicit anchor.
    if (menu?.creationAnchor) return creationPoint()
    const anchor = menu?.source ?? menu?.target
    if (anchor)
      return (
        placeEditorCardByNode(store, anchor, menu?.target ? 'left' : 'right') ?? creationPoint()
      )
    if (!menu?.toolbar) return creationPoint()
    const center = flow.screenToFlowPosition({
      x: window.innerWidth / 2,
      y: window.innerHeight / 2,
    })
    const point = {
      x: center.x - editorCardSize.width / 2,
      y: center.y - editorCardSize.height / 2,
    }
    const hit = flow.getIntersectingNodes({ ...point, ...editorCardSize }).at(-1)
    return hit ? (placeEditorCardByNode(store, hit.id, 'right') ?? point) : point
  }
  const add: AddNode = (type, ai = false, workspace) => {
    try {
      const created = state.add(
        type,
        workspace === 'timeline' || type === 'director' ? editorCardPosition() : creationPoint(),
        menu?.source,
        menu?.target,
        menu?.creationAnchor,
        ai,
        workspace === 'timeline' ? 'timeline' : undefined,
      )
      if (created && workspace === 'vector') {
        store.commands.renameNode(created, 'SVG 矢量图')
        store.commands.setAuthoring(created, {
          svg: '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="420"><rect x="220" y="150" width="200" height="120" rx="24" fill="#5689f9"/></svg>',
        })
        openWorkspace('image.vector', created)
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '操作失败')
      return
    }
    close()
    root.current?.focus({ preventScroll: true })
  }
  const { copy, paste, pasteText } = useCanvasClipboard(
    store,
    pointer,
    root,
    setNotice,
    close,
    uploads.receive,
  )
  const toolContext = (nodeId?: string, edgeId?: string): ToolContext => ({
    editor: store,
    openWorkspace,
    nodeId,
    edgeId,
    point: menu ?? pointer.current,
    copy,
    paste,
    download: (url) => {
      const link = document.createElement('a')
      link.href = url
      link.download = ''
      link.click()
    },
  })
  const executeTool = (id: string, nodeId?: string, edgeId?: string) => {
    const context = toolContext(nodeId, edgeId)
    if (id === 'canvas.add-image-editor') context.point = creationPoint()
    void toolRegistry
      .execute(id, context)
      .catch((error: unknown) => setNotice(error instanceof Error ? error.message : '操作失败'))
    close()
    root.current?.focus({ preventScroll: true })
  }
  const openOutput = useCallback(
    (id: string, point: { x: number; y: number }, direction: 'source' | 'target' = 'source') => {
      const node = store.read().nodes.find((n) => n.id === id)
      if (!node) return
      setMenu({
        ...point,
        kind: 'add',
        source: direction === 'source' ? id : undefined,
        target: direction === 'target' ? id : undefined,
        creationPoint: {
          x:
            direction === 'target'
              ? node.position.x - 600
              : node.position.x +
                canvasViewRegistry.get(node.type).size(node, store.read().catalog).width +
                120,
          y: node.position.y,
        },
      })
    },
    [store],
  )
  const editing = (target: EventTarget | null) =>
    target instanceof Element &&
    !!target.closest(
      'textarea,input,select,[contenteditable="true"],[role="dialog"],[data-canvas-controls]',
    )
  const openMenu = (
    event: React.MouseEvent | MouseEvent,
    kind: MenuPosition['kind'],
    id?: string,
  ) => {
    if (editing(event.target)) return
    event.preventDefault()
    event.stopPropagation()
    if (kind === 'node' && id) {
      if (!state.selectedIds.includes(id)) state.select(id)
      setSelectedEdges([])
    }
    if (kind === 'edge' && id) {
      state.select(null)
      setSelectedEdges([id])
    }
    if (kind === 'canvas') {
      state.select(null)
      setSelectedEdges([])
    }
    setMenu({ x: event.clientX, y: event.clientY, kind, id })
  }
  const pendingPaths: { id: string; path: string }[] = []
  if (menu?.source || menu?.target) {
    const pendingNodes = menu.source
      ? connectionSources(state, menu.source)
      : state.nodes.filter((node) => node.id === menu.target)
    for (const node of pendingNodes) {
      const size = canvasViewRegistry.get(node.type).size(node, state.catalog)
      const internal = flow.getInternalNode(node.id)
      const handle = internal?.internals.handleBounds?.[menu.source ? 'source' : 'target']?.[0]
      const anchor = flow.flowToScreenPosition(
        internal && handle
          ? {
              x: internal.internals.positionAbsolute.x + handle.x + handle.width / 2,
              y: internal.internals.positionAbsolute.y + handle.y + handle.height / 2,
            }
          : {
              x: node.position.x + (menu.source ? size.width : 0),
              y: node.position.y + size.height / 2,
            },
      )
      const path = getBezierPath({
        sourceX: menu.source ? anchor.x : menu.x,
        sourceY: menu.source ? anchor.y : menu.y,
        sourcePosition: Position.Right,
        targetX: menu.source ? menu.x : anchor.x,
        targetY: menu.source ? menu.y : anchor.y,
        targetPosition: Position.Left,
      })[0]
      pendingPaths.push({ id: node.id, path })
    }
  }
  return (
    <NodeUploadContext.Provider
      value={(node, file) =>
        uploads.receive([file], { x: 0, y: 0 }, { id: node.id, expected: node.data.result?.id })
      }
    >
      <OutputContext.Provider value={openOutput}>
        {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- The focusable canvas root handles editor shortcuts; editing() excludes input controls. */}
        <main
          ref={root}
          tabIndex={-1}
          onFocusCapture={(event) => trackFocus(event.target)}
          onBlurCapture={(event) => trackFocus(event.relatedTarget)}
          className="canvas-workspace relative h-dvh w-full overflow-hidden focus:outline-none [&_.react-flow__node:focus-visible_.canvas-node]:border-ring"
          onDragOver={(event) => {
            if (!event.dataTransfer.types.includes('Files')) return
            event.preventDefault()
            event.dataTransfer.dropEffect = state.writable ? 'copy' : 'none'
            setDraggingFiles(state.writable)
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node)) setDraggingFiles(false)
          }}
          onDrop={(event) => {
            if (!event.dataTransfer.types.includes('Files')) return
            event.preventDefault()
            setDraggingFiles(false)
            uploads.receive(Array.from(event.dataTransfer.files), {
              x: event.clientX,
              y: event.clientY,
            })
          }}
          onPaste={(event) => {
            if (!event.currentTarget.contains(event.target as Node) || editing(event.target)) return
            event.preventDefault()
            const point =
              pointer.current.x || pointer.current.y
                ? pointer.current
                : { x: window.innerWidth / 2, y: window.innerHeight / 2 }
            const files = Array.from(event.clipboardData.files)
            if (files.length) uploads.receive(files, point)
            else pasteText(event.clipboardData.getData('text/plain'), point)
          }}
          onPointerMove={(event) => {
            pointer.current = { x: event.clientX, y: event.clientY }
          }}
          onKeyDown={(event) => {
            if (!event.currentTarget.contains(event.target as Node)) return
            if (event.key === 'Escape') {
              if (crew.meeting && !menu && !editing(event.target) && !event.nativeEvent.isComposing)
                crew.dismiss()
              connectionCanceled.current = true
              flowStore.getState().cancelConnection()
              close()
              return
            }
            if (editing(event.target) || event.nativeEvent.isComposing) return
            const command = event.metaKey || event.ctrlKey,
              key = event.key.toLowerCase()
            if (command && ['+', '=', '-', '0'].includes(key)) {
              event.preventDefault()
              if (key === '0') void zoomActions.fitView()
              else if (key === '-') void zoomActions.zoomOut()
              else void zoomActions.zoomIn()
            } else if (
              !command &&
              !event.altKey &&
              !event.shiftKey &&
              (key === 'v' || key === 'h')
            ) {
              event.preventDefault()
              changeNavigationTool(key === 'h' ? 'hand' : 'move')
            } else if (command && key === 'a') {
              event.preventDefault()
              state.selectMany(
                state.nodes
                  .filter(
                    (node) =>
                      !state.nodes.some((group) => group.data.storyboard?.slots.includes(node.id)),
                  )
                  .map((node) => node.id),
              )
            } else if (command && key === 'z') {
              event.preventDefault()
              executeTool(event.shiftKey ? 'redo' : 'undo')
              close()
            } else if (command && key === 'c' && state.selectedIds.length) {
              event.preventDefault()
              executeTool('copy', state.selectedIds[0])
              close()
            } else if (command && key === 'd' && state.selectedIds.length) {
              event.preventDefault()
              executeTool('duplicate', state.selectedIds[0])
            } else if (key === 'delete' || key === 'backspace') {
              event.preventDefault()
              if (state.selectedIds.length) executeTool('delete', state.selectedIds[0])
              else selectedEdges.forEach((id) => executeTool('delete-edge', undefined, id))
              setSelectedEdges([])
              close()
            } else if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
              event.preventDefault()
              const node = state.nodes.find((n) => n.id === state.selectedId)
              setMenu({
                ...(node
                  ? flow.flowToScreenPosition({ x: node.position.x + 100, y: node.position.y + 80 })
                  : pointer.current),
                kind: node ? 'node' : 'canvas',
                id: node?.id,
              })
            }
          }}
          onDoubleClick={(event) => {
            if ((event.target as HTMLElement).closest('.react-flow__pane'))
              setMenu({ x: event.clientX, y: event.clientY, kind: 'add' })
          }}
        >
          <ReactFlow<FlowNode>
            proOptions={{ hideAttribution: true }}
            nodes={nodes}
            edges={edgesHidden ? [] : edges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            connectionLineComponent={FlowConnection}
            connectOnClick={false}
            elevateNodesOnSelect={false}
            colorMode={theme}
            minZoom={canvasMinZoom}
            maxZoom={canvasMaxZoom}
            snapToGrid={snapToGrid}
            snapGrid={canvasGrid}
            defaultViewport={state.viewport}
            data-navigation-tool={navigationTool}
            panOnScroll
            panOnDrag={navigationTool === 'hand' ? [0, 1] : [1]}
            selectionOnDrag={navigationTool === 'move'}
            panActivationKeyCode="Space"
            zoomOnScroll={false}
            zoomOnPinch
            zoomActivationKeyCode={['Control', 'Meta']}
            selectionKeyCode={navigationTool === 'move' ? 'Shift' : null}
            multiSelectionKeyCode={['Shift', 'Meta', 'Control']}
            nodesDraggable={state.writable && navigationTool === 'move'}
            nodesConnectable={state.writable && navigationTool === 'move'}
            elementsSelectable={navigationTool === 'move'}
            onMoveEnd={(_, viewport) => state.setViewport(viewport)}
            zoomOnDoubleClick={false}
            deleteKeyCode={null}
            onNodeDragStart={() => {
              close()
              store.commands.endHistory()
            }}
            onNodeDragStop={(_, _node, dragged) => finishDrag(dragged)}
            onSelectionDragStart={() => {
              close()
              store.commands.endHistory()
            }}
            onSelectionDragStop={(_, dragged) => finishDrag(dragged)}
            onMoveStart={close}
            onNodesChange={onNodesChange}
            onEdgesChange={(changes) => {
              for (const change of changes) {
                if (change.type === 'remove') state.removeEdges([change.id])
                if (change.type === 'select')
                  setSelectedEdges((ids) =>
                    change.selected
                      ? [...new Set([...ids, change.id])]
                      : ids.filter((id) => id !== change.id),
                  )
              }
            }}
            onNodeClick={() => {
              setSelectedEdges([])
              close()
            }}
            onNodeDoubleClick={(event, node) => {
              if (node.type === 'text') return
              if (editing(event.target) || (event.target as Element).closest('button')) return
              state.select(node.id)
              void flow.fitView({
                nodes: [{ id: node.id }],
                padding: 0.4,
                maxZoom: 1,
                duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 200,
              })
            }}
            onEdgeClick={() => {
              state.select(null)
              close()
            }}
            onPaneClick={() => {
              state.select(null)
              close()
              setSelectedEdges([])
              root.current?.focus({ preventScroll: true })
            }}
            onPaneContextMenu={(event) => openMenu(event, 'canvas')}
            onNodeContextMenu={(event, node) => openMenu(event, 'node', node.id)}
            onEdgeContextMenu={(event, edge) => openMenu(event, 'edge', edge.id)}
            onEdgeMouseEnter={(_, edge) => setHoveredEdge(edge.id)}
            onEdgeMouseLeave={() => setHoveredEdge(null)}
            onConnectStart={(event) => {
              connectionCanceled.current = false
              const point = 'touches' in event ? event.touches[0] : event
              connectStart.current = { x: point.clientX, y: point.clientY }
              close()
            }}
            onConnect={({ source, target }) => {
              if (!connectionCanceled.current) state.connect(source, target)
            }}
            isValidConnection={({ source, target }) =>
              state.writable && canConnect(state, source, target)
            }
            onConnectEnd={(event, connection) => {
              if (connectionCanceled.current) return
              const point = 'changedTouches' in event ? event.changedTouches[0] : event
              if (
                Math.hypot(
                  point.clientX - connectStart.current.x,
                  point.clientY - connectStart.current.y,
                ) < 5
              )
                return
              if (!connection.isValid && connection.fromNode) {
                const position = flow.screenToFlowPosition(
                  { x: point.clientX, y: point.clientY },
                  { snapToGrid: false },
                )
                const hit = flow.getIntersectingNodes({ ...position, width: 1, height: 1 }).at(-1)
                if (hit) {
                  const reverse = connection.fromHandle?.type === 'target'
                  const source = reverse ? hit.id : connection.fromNode.id
                  const target = reverse ? connection.fromNode.id : hit.id
                  if (store.read().writable && canConnect(store.read(), source, target))
                    state.connect(source, target)
                  return
                }
              }
              if (!connection.isValid && !connection.toNode && connection.fromNode) {
                setMenu({
                  x: point.clientX,
                  y: point.clientY,
                  kind: 'add',
                  source:
                    connection.fromHandle?.type === 'source' ? connection.fromNode.id : undefined,
                  target:
                    connection.fromHandle?.type === 'target' ? connection.fromNode.id : undefined,
                  creationPoint: flow.screenToFlowPosition(
                    { x: point.clientX, y: point.clientY },
                    { snapToGrid: false },
                  ),
                  creationAnchor:
                    connection.fromHandle?.type === 'target' ? 'right-center' : 'left-center',
                })
              }
            }}
          >
            <SelectionRegion />
            <CanvasSharedCursors />
            <SelectionToolbar key={state.selectedIds.join(':')} execute={executeTool} />
            <Background gap={24} size={1} color="var(--color-canvas-dot)" />
            {minimap && (
              <MiniMap
                position="bottom-left"
                ariaLabel="画布小地图"
                pannable
                zoomable
                bgColor="var(--color-surface-dim)"
                nodeColor="var(--color-muted-foreground)"
                nodeStrokeColor="var(--color-soft)"
                maskColor="rgba(0, 0, 0, 0.5)"
                className="!bottom-[150px] !left-4 !m-0 overflow-hidden rounded-2xl border border-line md:!bottom-[88px]"
              />
            )}
          </ReactFlow>
          {crew.visible && <CrewLayer {...crew} />}
          {pendingPaths.length > 0 && (
            <svg
              className="pointer-events-none absolute inset-0 z-[4] size-full"
              aria-hidden="true"
            >
              {pendingPaths.map(({ id, path }) => (
                <FlowingPath key={id} path={path} active screenScale={flow.getZoom()} />
              ))}
            </svg>
          )}
          <input
            ref={uploadInputRef}
            type="file"
            accept={MEDIA_UPLOAD_ACCEPT}
            multiple
            className="hidden"
            aria-label="上传素材"
            onChange={(event) => {
              uploads.picked(Array.from(event.target.files ?? []))
              event.target.value = ''
            }}
          />
          {draggingFiles && (
            <div className="pointer-events-none absolute inset-3 z-[74] grid place-items-center rounded-2xl border border-dashed border-contrast/50 bg-black/40 text-sm">
              松开上传素材
            </div>
          )}
          <ImageUploadStatus
            pause={uploads.pause}
            jobs={uploadJobs}
            retry={uploads.retry}
            dismiss={uploads.dismiss}
          />
          <CanvasSaveControls crewVisible={crew.visible} toggleCrew={crew.toggleVisibility} />
          <CanvasCollaborationPresence />
          {scopeId?.startsWith('personal:') && <CanvasAgentConnectLauncher />}
          <CanvasViewControls
            canArrange={state.writable && state.nodes.length > 1}
            arrange={() => {
              store.commands.arrangeCanvas()
              close()
            }}
            minimap={minimap}
            toggleMinimap={() => setMinimap((value) => !value)}
            edgesHidden={edgesHidden}
            toggleEdges={() => {
              setEdgesHidden((value) => !value)
              setSelectedEdges([])
              setHoveredEdge(null)
              setFocusedEdge(null)
              close()
            }}
            snapToGrid={snapToGrid}
            toggleSnap={() => setSnapToGrid((value) => !value)}
            mod={mod}
          />
          <CanvasToolbar
            agentControl={
              <ReferenceFocusContext.Provider
                value={(id) => {
                  store.commands.select(id)
                  void flow.fitView({
                    nodes: [{ id }],
                    maxZoom: 1,
                    padding: 0.4,
                    duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches
                      ? 0
                      : 200,
                  })
                }}
              >
                <CanvasMeetingContext.Provider value={crew.visible ? crew : null}>
                  {agentControl}
                </CanvasMeetingContext.Provider>
              </ReferenceFocusContext.Provider>
            }
            addTrigger={addTrigger}
            menuOpen={!!menu?.toolbar}
            writable={state.writable}
            canUndo={!!state.past.length}
            canRedo={!!state.future.length}
            mod={mod}
            navigationTool={navigationTool}
            changeNavigationTool={changeNavigationTool}
            openToolbarMenu={openToolbarMenu}
            leaveAddMenu={leaveAddMenu}
            execute={executeTool}
          />
          {menu && (
            <CanvasMenus
              team={scopeId?.startsWith('team:')}
              menu={menu}
              writable={state.writable}
              mod={mod}
              close={close}
              keepAddMenu={keepAddMenu}
              leaveAddMenu={leaveAddMenu}
              addTrigger={addTrigger}
              showAddMenu={() => setMenu({ ...menu, kind: 'add' })}
              toolContext={toolContext}
              executeTool={executeTool}
              add={add}
              upload={() => {
                uploads.pick(
                  menu.toolbar ? { x: window.innerWidth / 2, y: window.innerHeight / 2 } : menu,
                )
                close()
              }}
            />
          )}
          {notice && (
            <div
              role="status"
              className="absolute bottom-[88px] left-1/2 z-[75] max-w-[calc(100vw-32px)] -translate-x-1/2 rounded-[var(--radius-navigation)] border border-line bg-surface-raised px-4 py-2.5 text-sm"
            >
              {notice}
            </div>
          )}
        </main>
      </OutputContext.Provider>
    </NodeUploadContext.Provider>
  )
}
