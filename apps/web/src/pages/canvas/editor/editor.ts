import { createTimelineExports } from './video/timeline-exports'
import { isTimelineNode, timelineNodeData } from './video/timeline-node'
import { prepareBatch } from '@/pages/canvas/editor/image/recipes/batch'
import { isCinemaLook } from './cinema-look'
import { createStoryboardCommands } from './storyboard/commands'
import { createGroupCommands } from './groups/commands'
import { resolveGroupDrop } from './groups/drop'
import { expandGroupPositions, isContainer, memberIds } from './groups/membership'
import { QueryClient } from '@tanstack/react-query'
import { createCanvasDocumentStore } from '@/pages/canvas/store/canvas-document-store'
import { createCanvasSessionStore } from '@/pages/canvas/store/canvas-session-store'
import { createCanvasCursorStore } from '@/pages/canvas/store/canvas-cursor-store'
import { createImageRuntime } from './image/runtime'
import type { CanvasNodeGenerationBatch, CanvasSnapshot, SavedNode } from '@/types/canvas'
import { canConnect, type CanvasDocument, type CanvasNode, type NodeKind } from './document'
import { restoreCanvas, serializeCanvas } from './persistence'
import { nodePolicies } from './nodes/builtins'
import { patchLayer, type LayerComposition } from './image/layers/document'
import { sameCanvasNode } from './collaboration'
import { selectableOutputs } from './image/outputs'
import { isActiveTask } from './image/generation'
import { readScriptDocument } from './script/document'
import {
  getModel,
  selectModel,
  validValue,
  type ModelTemplate,
  type ParameterValue,
} from '@opengencanvas/client/lib/models/parameters'
import { updateNode, connectNodes, removeNodes, removeEdges } from './commands'
import { editPrompt, reconcilePrompts, type PromptPart } from './prompt'
import { textColorPattern, textDataFits } from './nodes/text-document'

import { arrangeSelection, cloneGraph, selectedGraph, type SelectionLayout } from './selection'
import { arrangeCanvas } from './arrangement'

const snapshot = ({ nodes, edges }: CanvasDocument): CanvasDocument => ({ nodes, edges })
const emptyCatalog: ModelTemplate[] = []

function scriptVersionAssets(
  node: CanvasNode,
  nodes: CanvasNode[],
  view: NonNullable<CanvasNode['data']['scriptView']>,
) {
  return [
    ...new Map(
      [
        ...(node.data.scriptAssets ?? []),
        ...nodes.flatMap((item) =>
          item.data.result && view.mediaVersions?.some((v) => v.assetId === item.data.result?.id)
            ? [item.data.result]
            : [],
        ),
      ]
        .filter(
          (asset): asset is NonNullable<CanvasNode['data']['scriptAssets']>[number] =>
            asset.contentType !== 'audio/mpeg' && asset.contentType !== 'audio/wav',
        )
        .map((asset) => [asset.id, asset]),
    ).values(),
  ]
}

export type CanvasEditor = ReturnType<typeof createCanvasEditor>

export function createCanvasEditor(
  catalog: ModelTemplate[] = [],
  queryClient = new QueryClient(),
  scope = crypto.randomUUID(),
) {
  const document = createCanvasDocumentStore()
  const session = createCanvasSessionStore()
  const cursors = createCanvasCursorStore()
  let acquireLocks: ((ids: string[], restore?: boolean) => Promise<void>) | undefined
  const canEditNode = (id: string) => {
    const state = session.getState()
    return (
      state.writable &&
      (!state.collaboration ||
        (state.collaborationReady &&
          (!state.knownNodeIds.includes(id) ||
            state.locks.some(
              (l) =>
                l.nodeId === id &&
                l.sessionId === state.collaborationSession &&
                Date.parse(l.expiresAt) > Date.now(),
            ))))
    )
  }
  const affected = (current: CanvasDocument, next: CanvasDocument) => {
    const ids = new Set<string>(),
      byID = new Map(next.nodes.map((n) => [n.id, n]))
    for (const n of current.nodes)
      if (byID.get(n.id) !== n && JSON.stringify(byID.get(n.id)) !== JSON.stringify(n))
        ids.add(n.id)
    const oldNodes = new Map(current.nodes.map((n) => [n.id, n]))
    for (const n of next.nodes) {
      const old = oldNodes.get(n.id)
      if (!old || JSON.stringify(memberIds(old)) !== JSON.stringify(memberIds(n))) {
        for (const id of [...(old ? memberIds(old) : []), ...memberIds(n)]) ids.add(id)
      }
    }
    for (const n of current.nodes) if (!byID.has(n.id)) for (const id of memberIds(n)) ids.add(id)
    const before = new Map(current.edges.map((e) => [e.id, e])),
      after = new Map(next.edges.map((e) => [e.id, e]))
    for (const e of [...current.edges, ...next.edges])
      if (
        before.get(e.id) !== after.get(e.id) &&
        JSON.stringify(before.get(e.id)) !== JSON.stringify(after.get(e.id))
      ) {
        ids.add(e.source)
        ids.add(e.target)
      }
    return [...ids].filter((id) => current.nodes.some((n) => n.id === id))
  }
  const modelsKey = ['canvas-models', scope] as const
  queryClient.setQueryData(modelsKey, { models: catalog, status: '' })
  const remote = {
    catalog: () => queryClient.getQueryData<{ models: ModelTemplate[]; status: string }>(modelsKey),
  }
  // A lock refresh can rebuild the same graph. Compare editable content, not
  // object identity, while still refusing to apply a command over new edits.
  const documentUnchanged = (before: CanvasDocument) => {
    const current = document.getState()
    if (current.nodes === before.nodes && current.edges === before.edges) return true
    const graph = (value: CanvasDocument) =>
      serializeCanvas({
        ...value,
        name: '',
        viewport: { x: 0, y: 0, zoom: 1 },
        catalog: remote.catalog()?.models ?? emptyCatalog,
      })
    const a = graph(before),
      b = graph(current),
      nodes = new Map(b.nodes.map((n) => [n.id, n])),
      edges = new Map(b.edges.map((e) => [e.id, JSON.stringify(e)]))
    return (
      a.nodes.length === b.nodes.length &&
      a.edges.length === b.edges.length &&
      a.nodes.every((n) => sameCanvasNode(n, nodes.get(n.id))) &&
      a.edges.every((e) => edges.get(e.id) === JSON.stringify(e))
    )
  }
  // An imperative snapshot for commands/persistence, never a React subscription or second store.
  const read = () => ({
    ...document.getState(),
    ...session.getState(),
    catalog:
      queryClient.getQueryState(modelsKey)?.status === 'error'
        ? emptyCatalog
        : (remote.catalog()?.models ?? emptyCatalog),
    catalogStatus: remote.catalog()?.status ?? '',
  })
  let pending: { owner: symbol; document: CanvasDocument; changed: boolean } | null = null
  const reconcile = (value: CanvasDocument) => reconcilePrompts(images.reconcile(value))
  const finishHistory = (owner?: symbol) => {
    if (!pending || (owner && pending.owner !== owner)) return
    const before = pending.document
    const changed = pending.changed
    pending = null
    const current = document.getState()
    if (changed) document.setState({ past: [...current.past, before].slice(-100), future: [] })
  }
  const selectMany = (ids: string[]) => {
    const existing = new Set(document.getState().nodes.map((node) => node.id))
    const selectedIds = [...new Set(ids)].filter((id) => existing.has(id))
    const current = session.getState().selectedIds
    if (
      current.length === selectedIds.length &&
      current.every((id, index) => id === selectedIds[index])
    )
      return
    finishHistory()
    session.setState({ selectedIds, selectedId: selectedIds.length === 1 ? selectedIds[0] : null })
  }
  const commit = (next: CanvasDocument, selectedId?: string | null) => {
    const current = document.getState()
    if (
      !session.getState().writable ||
      (next.nodes === current.nodes && next.edges === current.edges)
    )
      return
    if (session.getState().collaboration) {
      if (!session.getState().collaborationReady) return
      const missing = affected(current, next).filter((id) => !canEditNode(id))
      if (missing.length) {
        if (acquireLocks)
          void acquireLocks(missing)
            .then(() => {
              if (!documentUnchanged(current)) throw new Error('画布已变化，请重试操作')
              commit(next, selectedId)
            })
            .catch((e) =>
              session.setState({
                collaborationError: e instanceof Error ? e.message : '节点暂不可编辑',
              }),
            )
        return
      }
    }
    next = reconcilePrompts(next, current)
    if (pending) pending.changed = true
    document.setState({
      ...next,
      ...(pending ? {} : { past: [...current.past, snapshot(current)].slice(-100), future: [] }),
    })
    selectMany(
      selectedId === undefined ? session.getState().selectedIds : selectedId ? [selectedId] : [],
    )
  }
  const timelineExports = createTimelineExports()
  const syncTimelineExports = () => {
    if (timelineExports.store.getState().tasks.size)
      timelineExports.synchronize(
        document.getState().nodes,
        session.getState().hydration,
        canEditNode,
      )
  }
  document.subscribe(syncTimelineExports)
  session.subscribe(syncTimelineExports)
  const images = createImageRuntime({
    queryClient,
    scope,
    document: () => document.getState(),
    writable: () => session.getState().writable,
    applyResults: () => applyResults(),
    insertNode: (node) => {
      finishHistory()
      const current = document.getState()
      commit({ nodes: [...current.nodes, node], edges: current.edges }, node.id)
    },
  })
  const applyResults = () => {
    if (!session.getState().writable) return
    const current = document.getState()
    let next = reconcile(current)
    if (session.getState().collaboration)
      next = {
        ...next,
        nodes: next.nodes.map((n) =>
          canEditNode(n.id) ? n : (current.nodes.find((old) => old.id === n.id) ?? n),
        ),
      }
    // Results are system updates: no history entry, no redo invalidation.
    if (next !== current) {
      if (pending) pending.document = reconcile(pending.document)
      document.setState(next)
    }
  }
  const movePositions = (
    positions: Record<string, CanvasNode['position']>,
    dropMeasurements?: Record<string, { width: number; height: number }>,
  ) => {
    const current = document.getState()
    const expanded = expandGroupPositions(current.nodes, positions)
    let changed = false
    const nodes = current.nodes.map((node) => {
      const position = expanded[node.id]
      if (!position || (node.position.x === position.x && node.position.y === position.y))
        return node
      changed = true
      return { ...node, position }
    })
    if (changed) {
      const moved = new Set(
        current.nodes
          .filter((node) => {
            const position = positions[node.id]
            return position && (position.x !== node.position.x || position.y !== node.position.y)
          })
          .map((node) => node.id),
      )
      commit({
        nodes: dropMeasurements
          ? resolveGroupDrop(nodes, moved, read().catalog, dropMeasurements)
          : nodes,
        edges: current.edges,
      })
    }
  }
  const groups = createGroupCommands({
    read,
    change: (next, selectedId) => {
      finishHistory()
      commit(next, selectedId)
    },
  })
  const commands = {
    ...groups,
    ...createStoryboardCommands({
      read,
      change: (next, selectedId) => {
        finishHistory()
        commit(next, selectedId)
      },
    }),
    applyAgentDocument(value: CanvasSnapshot) {
      if (!read().writable) throw new Error('画布尚不可编辑')
      finishHistory()
      const restored = restoreCanvas(value)
      commit({ nodes: restored.nodes, edges: restored.edges })
    },
    insertGraph(graph: CanvasDocument, selectedId?: string) {
      if (!read().writable) throw new Error('画布尚不可编辑')
      const current = document.getState()
      if (
        current.nodes.length + graph.nodes.length > 1000 ||
        current.edges.length + graph.edges.length > 4000
      )
        throw new Error('画布节点或连线数量已达上限')
      if (graph.nodes.some((n) => current.nodes.some((existing) => existing.id === n.id)))
        throw new Error('节点已存在')
      finishHistory()
      commit(
        { nodes: [...current.nodes, ...graph.nodes], edges: [...current.edges, ...graph.edges] },
        selectedId,
      )
    },
    setWritable(writable: boolean) {
      finishHistory()
      session.setState({ writable })
      if (writable) applyResults()
    },
    setName(name: string) {
      if (session.getState().writable && name.slice(0, 200) !== document.getState().name)
        document.setState({ name: name.slice(0, 200) })
    },
    setViewport(viewport: CanvasSnapshot['viewport']) {
      const old = document.getState().viewport
      if (
        session.getState().writable &&
        (viewport.x !== old.x || viewport.y !== old.y || viewport.zoom !== old.zoom)
      )
        document.setState({ viewport })
    },
    load(value: CanvasSnapshot, serverNodes?: CanvasSnapshot['nodes']) {
      pending = null
      const restored = restoreCanvas(value)
      images.load(value.nodes, serverNodes)
      document.setState({
        nodes: restored.nodes,
        edges: restored.edges,
        name: restored.name,
        viewport: restored.viewport,
        past: [],
        future: [],
      })
      session.setState({
        selectedId: null,
        selectedIds: [],
        hydration: session.getState().hydration + 1,
      })
    },
    receiveRemote(
      value: CanvasSnapshot,
      base: CanvasSnapshot,
      remote: CanvasSnapshot,
      ownNodes: Set<string>,
    ) {
      const current = document.getState(),
        restored = restoreCanvas(value),
        server = restoreCanvas(remote)
      const old = new Map(base.nodes.map((n) => [n.id, n])),
        fresh = new Map(remote.nodes.map((n) => [n.id, n]))
      const changed = new Set(
        [...old.keys(), ...fresh.keys()].filter(
          (id) => !ownNodes.has(id) && !sameCanvasNode(old.get(id), fresh.get(id)),
        ),
      )
      const oldEdges = new Map(
          base.edges.map((e) => [e.id, JSON.stringify({ ...e, version: undefined })]),
        ),
        newEdges = new Map(
          remote.edges.map((e) => [e.id, JSON.stringify({ ...e, version: undefined })]),
        )
      const changedEdges = new Set(
        [...oldEdges.keys(), ...newEdges.keys()].filter(
          (id) => oldEdges.get(id) !== newEdges.get(id),
        ),
      )
      const project = (history: CanvasDocument): CanvasDocument => ({
        nodes: [
          ...history.nodes.filter((n) => !changed.has(n.id)),
          ...server.nodes.filter((n) => changed.has(n.id)),
        ],
        edges: [
          ...history.edges.filter((e) => !changedEdges.has(e.id)),
          ...server.edges.filter((e) => changedEdges.has(e.id)),
        ],
      })
      images.load(value.nodes, remote.nodes, true)
      document.setState({
        nodes: restored.nodes,
        edges: restored.edges,
        name: value.name,
        viewport: current.viewport,
        past: current.past.map(project),
        future: current.future.map(project),
      })
      selectMany(session.getState().selectedIds)
    },
    setCatalog(models: ModelTemplate[], status = '') {
      queryClient.setQueryData(modelsKey, { models, status })
    },
    initializeModels() {
      if (!session.getState().writable) return
      const current = document.getState()
      const catalog = read().catalog
      let changed = false
      const nodes = current.nodes.map((node) => {
        if (!canEditNode(node.id)) return node
        if (node.data.generation || isTimelineNode(node)) return node
        const kind = nodePolicies.get(node.type).modelKind
        const model = kind && catalog.find((item) => item.kind === kind)
        if (!model) return node
        changed = true
        return { ...node, data: { ...node.data, generation: selectModel(undefined, model) } }
      })
      if (changed) {
        finishHistory()
        commit({ nodes, edges: current.edges })
      }
    },
    beginHistory(owner = Symbol('canvas-history')) {
      if (pending?.owner === owner) return owner
      finishHistory()
      if (session.getState().writable)
        pending = { owner, document: snapshot(document.getState()), changed: false }
      return owner
    },
    endHistory: finishHistory,
    add(
      type: NodeKind,
      position: CanvasNode['position'],
      source?: string,
      target?: string,
      anchor: 'top-left' | 'left-center' | 'right-center' = 'top-left',
      ai = false,
      variant?: 'timeline',
    ) {
      const timeline = type === 'video' && variant === 'timeline'
      if (
        session.getState().scopeId?.startsWith('team:') &&
        (type === 'script' || type === 'director')
      )
        return
      if (type === 'group' || type === 'storyboard') throw new Error('请通过分组工具组织已有节点')
      if (!session.getState().writable || document.getState().nodes.length >= 1000) return
      finishHistory()
      const current = document.getState(),
        id = crypto.randomUUID()
      const policy = nodePolicies.get(type)
      const catalog = read().catalog
      const peers = [
        current.nodes.find((n) => n.id === (source ?? target)),
        ...current.nodes.slice().reverse(),
      ]
      const recent = peers.find(
        (n) =>
          n &&
          n.type === type &&
          !n.data.imageOperation &&
          !n.data.imageRecipe &&
          !n.data.repaint &&
          !n.data.imageEditor &&
          !n.data.layerComposition &&
          n.data.generation &&
          catalog.some(
            (m) =>
              m.kind === policy.modelKind && m.id === n.data.generation?.modelId && m.canGenerate,
          ),
      )
      const model =
        getModel(recent?.data.generation?.modelId, catalog) ??
        catalog.find(
          (item) =>
            item.kind === policy.modelKind && (type !== 'audio' || item.audioMode === 'tts'),
        )
      const node: CanvasNode = {
        id,
        type,
        schemaVersion: 1,
        position,
        name: timeline
          ? '视频剪辑'
          : `${ai && type === 'text' ? 'AI 文本' : policy.defaultName} ${current.nodes.filter((n) => n.type === type).length + 1}`,
        data: timeline
          ? timelineNodeData()
          : {
              ...policy.createData(),
              ...(model
                ? {
                    generation: selectModel(
                      recent?.data.generation && { ...recent.data.generation, drafts: {} },
                      model,
                    ),
                  }
                : {}),
              ...(ai && type === 'text'
                ? {
                    authoring: {
                      instruction: '',
                      textModelId: peers.find(
                        (n) => n?.type === 'text' && n.data.authoring?.textModelId,
                      )?.data.authoring?.textModelId,
                    },
                  }
                : {}),
              ...(type === 'audio' && model?.audioMode
                ? {
                    audio: {
                      mode: model.audioMode,
                      drafts: {},
                      voiceId: recent?.data.audio?.voiceId,
                    },
                  }
                : {}),
            },
      }
      if (anchor !== 'top-left') {
        const size = policy.size(node, read().catalog)
        node.position = {
          x: position.x - (anchor === 'right-center' ? size.width : 0),
          y: position.y - size.height / 2,
        }
      }
      let next: CanvasDocument = { nodes: [...current.nodes, node], edges: current.edges }
      if (source) {
        if (!canConnect(next, source, id))
          throw new Error(
            isContainer(current.nodes.find((n) => n.id === source) ?? node)
              ? '分组内容无法全部连接到此节点'
              : '该节点无法作为输入',
          )
        next = connectNodes(next, source, id)
      }
      if (target) {
        if (!canConnect(next, id, target)) throw new Error('无法连接到目标节点')
        next = connectNodes(next, id, target)
      }
      commit(next, id)
      return id
    },
    setAuthoring(id: string, patch: NonNullable<CanvasNode['data']['authoring']>) {
      if (!canEditNode(id)) return
      commit(
        updateNode(document.getState(), id, (n) => ({
          ...n,
          data: { ...n.data, authoring: { ...n.data.authoring, ...patch } },
        })),
      )
    },
    replaceMedia(id: string, asset: CanvasNode['data']['result'], expected?: string) {
      if (!canEditNode(id)) throw new Error('节点已锁定或画布只读')
      const current = document.getState()
      const node = current.nodes.find((n) => n.id === id)
      if (
        !node ||
        node.data.result?.id !== expected ||
        !['image', 'video', 'audio'].includes(node.type) ||
        node.data.layerComposition ||
        (asset && !asset.contentType.startsWith(node.type + '/'))
      )
        throw new Error('素材或节点已变化，请重试')
      const runtime = images.read()
      const taskId = runtime.nodeTasks[id]
      if (runtime.submissions[id] || isActiveTask(runtime.tasks[taskId]))
        throw new Error('请等待当前任务结束')
      finishHistory()
      const next = updateNode(current, id, (n) => ({
        ...n,
        data: {
          ...n.data,
          result: asset,
          outputSelection: undefined,
          ...(taskId ? { authoring: { ...n.data.authoring, mutedTaskId: taskId } } : {}),
        },
      }))
      // An empty source cannot back a saved structured mention. Keep the wire for the next run.
      if (!asset)
        next.nodes = next.nodes.map((n) =>
          n.data.promptParts?.some((p) => p.type === 'reference' && p.nodeId === id)
            ? {
                ...n,
                data: {
                  ...n.data,
                  promptParts: n.data.promptParts.filter(
                    (p) => p.type !== 'reference' || p.nodeId !== id,
                  ),
                },
              }
            : n,
        )
      commit(next)
    },
    insertNode(node: CanvasNode, sourceId?: string) {
      if (!session.getState().writable) throw new Error('画布尚不可编辑')
      const current = document.getState()
      if (current.nodes.some((n) => n.id === node.id)) throw new Error('节点已存在')
      if (current.nodes.length >= 1000) throw new Error('画布最多支持 1000 个节点')
      if (sourceId && !current.nodes.some((n) => n.id === sourceId)) throw new Error('原节点已删除')
      if (sourceId && current.edges.length >= 4000) throw new Error('画布连接数量已达上限')
      finishHistory()
      const next = { nodes: [...current.nodes, node], edges: current.edges }
      commit(sourceId ? connectNodes(next, sourceId, node.id) : next, node.id)
    },
    select(selectedId: string | null) {
      selectMany(selectedId ? [selectedId] : [])
    },
    selectMany,
    move(id: string, position: CanvasNode['position']) {
      movePositions({ [id]: position })
    },
    moveMany(positions: Record<string, CanvasNode['position']>) {
      if (!session.getState().writable) return
      finishHistory()
      movePositions(positions)
    },
    dropMany(
      positions: Record<string, CanvasNode['position']>,
      measurements: Record<string, { width: number; height: number }> = {},
    ) {
      if (!session.getState().writable) return
      finishHistory()
      movePositions(positions, measurements)
    },
    renameNode(id: string, name: string) {
      const value = name.trim().slice(0, 200)
      if (!value) return
      finishHistory()
      commit(
        updateNode(document.getState(), id, (node) =>
          node.name === value ? node : { ...node, name: value },
        ),
      )
    },
    arrange(ids: string[], layout: SelectionLayout) {
      commands.moveMany(
        arrangeSelection(
          selectedGraph(document.getState(), ids).nodes.filter(
            (node) =>
              !document
                .getState()
                .nodes.some(
                  (group) =>
                    ids.includes(group.id) &&
                    isContainer(group) &&
                    memberIds(group).includes(node.id),
                ),
          ),
          layout,
          read().catalog,
        ),
      )
    },
    arrangeCanvas() {
      if (!session.getState().writable) return
      commands.moveMany(arrangeCanvas(document.getState(), read().catalog))
    },
    pasteGraph(graph: CanvasDocument, position: CanvasNode['position']) {
      if (!session.getState().writable || !graph.nodes.length) return
      const current = document.getState()
      if (current.nodes.length + graph.nodes.length > 1000)
        throw new Error('画布最多支持 1000 个节点')
      if (current.edges.length + graph.edges.length > 4000) throw new Error('画布连接数量已达上限')
      const cloned = cloneGraph(graph, position)
      finishHistory()
      commit({
        nodes: [...current.nodes, ...cloned.nodes],
        edges: [...current.edges, ...cloned.edges],
      })
      selectMany(cloned.nodes.map((node) => node.id))
    },
    duplicateMany(ids: string[]) {
      const graph = selectedGraph(document.getState(), ids)
      if (!graph.nodes.length) return
      commands.pasteGraph(graph, {
        x: Math.min(...graph.nodes.map((node) => node.position.x)) + 40,
        y: Math.min(...graph.nodes.map((node) => node.position.y)) + 40,
      })
    },
    setLayerComposition(
      id: string,
      value: LayerComposition,
      assets?: CanvasNode['data']['layerAssets'],
    ) {
      if (!read().writable) return
      commit(
        updateNode(document.getState(), id, (node) =>
          node.type !== 'image'
            ? node
            : {
                ...node,
                data: {
                  ...node.data,
                  layerComposition: value,
                  ...(assets ? { layerAssets: assets } : {}),
                },
              },
        ),
      )
    },
    extractLayer(
      nodeId: string,
      layerId: string,
      position?: CanvasNode['position'],
      detach = false,
    ) {
      if (!read().writable) return
      const state = read(),
        source = state.nodes.find((n) => n.id === nodeId),
        doc = source?.data.layerComposition
      const layer = doc?.layers.find((l) => l.id === layerId),
        asset = source?.data.layerAssets?.find((a) => a.id === layer?.assetId)
      if (!source || !doc || !layer || !asset) throw new Error('图层素材尚未加载')
      if (state.nodes.length >= 1000 || state.edges.length >= 4000)
        throw new Error('画布节点或连线已达上限')
      const id = crypto.randomUUID()
      const node: CanvasNode = {
        id,
        type: 'image',
        schemaVersion: 1,
        name: layer.name,
        position: position ?? {
          x: source.position.x + (source.size?.width ?? 480) + 96,
          y: source.position.y,
        },
        data: { text: '', prompt: '', result: asset },
      }
      finishHistory()
      commit(
        {
          nodes: [
            ...state.nodes.map((n) =>
              detach && n.id === nodeId
                ? {
                    ...n,
                    data: {
                      ...n.data,
                      layerComposition: patchLayer(doc, layer.id, { visible: false }),
                    },
                  }
                : n,
            ),
            node,
          ],
          edges: [
            ...state.edges,
            { id: crypto.randomUUID(), source: nodeId, target: id, order: 0, derived: true },
          ],
        },
        nodeId,
      )
      return id
    },
    selectImageOutput(id: string, taskId: string, assetId: string) {
      if (!session.getState().writable || images.read().nodeTasks[id] !== taskId) return
      const task = images.read().tasks[taskId]
      const output =
        task?.status === 'succeeded' &&
        selectableOutputs(task).find((item) => item.asset.id === assetId)
      if (!output) return
      commit(
        updateNode(document.getState(), id, (node) =>
          node.type !== 'image' || node.data.outputSelection?.assetId === assetId
            ? node
            : {
                ...node,
                data: { ...node.data, result: output.asset, outputSelection: { taskId, assetId } },
              },
        ),
      )
    },
    selectGenerationHistory(
      id: string,
      baseTaskId: string,
      version: CanvasNodeGenerationBatch,
      assetId: string,
    ) {
      const runtime = images.read()
      const current = document.getState()
      const node = current.nodes.find((item) => item.id === id)
      const asset = version.assets.find((item) => item.id === assetId)
      if (
        !node ||
        !asset ||
        !canEditNode(id) ||
        node.data.layerComposition ||
        runtime.nodeTasks[id] !== baseTaskId ||
        runtime.submissions[id] ||
        isActiveTask(runtime.tasks[baseTaskId])
      )
        return false
      const model = getModel(version.modelId, read().catalog)
      const generation =
        model?.kind === node.type &&
        (node.type !== 'audio' || model.audioMode === node.data.audio?.mode)
          ? selectModel(
              {
                modelId: version.modelId,
                templateRevision: version.templateRevision,
                parameters: version.parameters,
                drafts: { ...node.data.generation?.drafts, [version.modelId]: version.parameters },
              },
              model,
            )
          : node.data.generation
      finishHistory()
      commit(
        updateNode(current, id, (item) => ({
          ...item,
          data: {
            ...item.data,
            ...(version.nodePrompt !== undefined && {
              prompt: version.nodePrompt,
              promptParts: undefined,
            }),
            generation,
            result: asset,
            outputSelection: { taskId: version.taskId, assetId, baseTaskId },
            ...(item.data.authoring
              ? { authoring: { ...item.data.authoring, mutedTaskId: undefined } }
              : {}),
          },
        })),
      )
      return true
    },
    edit(id: string, value: string) {
      commit(
        updateNode(document.getState(), id, (node) => {
          const key = nodePolicies.get(node.type).inputField
          return node.data[key] === value
            ? node
            : {
                ...node,
                data: {
                  ...node.data,
                  [key]: value,
                  ...(key === 'text' ? { richText: undefined } : {}),
                  ...(key === 'prompt' ? { promptParts: undefined } : {}),
                },
              }
        }),
      )
    },
    editText(id: string, value: Pick<CanvasNode['data'], 'text' | 'richText'>) {
      if (!canEditNode(id)) return
      commit(
        updateNode(document.getState(), id, (node) => {
          if (node.type !== 'text') return node
          const data = { ...node.data, ...value }
          if (!textDataFits({ ...value, textColor: data.textColor }))
            throw new Error('文本内容超过保存上限')
          return { ...node, data }
        }),
      )
    },
    resizeText(id: string, size: NonNullable<CanvasNode['size']>) {
      if (
        !session.getState().writable ||
        ![size.width, size.height].every(
          (value) => Number.isFinite(value) && value >= 32 && value <= 4096,
        )
      )
        return
      finishHistory()
      commit(
        updateNode(document.getState(), id, (node) =>
          node.type !== 'text' ||
          (node.size?.width === size.width && node.size.height === size.height)
            ? node
            : { ...node, size },
        ),
      )
    },
    tintText(id: string, textColor: CanvasNode['data']['textColor']) {
      if (!canEditNode(id) || (textColor !== undefined && !textColorPattern.test(textColor))) return
      finishHistory()
      commit(
        updateNode(document.getState(), id, (node) => {
          if (node.type !== 'text' || node.data.textColor === textColor) return node
          const { text, richText } = node.data
          if (!textDataFits({ text, richText, textColor })) throw new Error('文本内容超过保存上限')
          return { ...node, data: { ...node.data, textColor } }
        }),
      )
    },
    editPrompt(id: string, parts: PromptPart[]) {
      if (!session.getState().writable) return
      const node = document.getState().nodes.find((item) => item.id === id)
      commit(
        editPrompt(
          document.getState(),
          id,
          parts,
          getModel(node?.data.generation?.modelId, read().catalog),
        ),
      )
    },
    reorderReferences(id: string, sourceIds: string[]) {
      const current = document.getState()
      const script = current.nodes.find((node) => node.id === id)?.type === 'script'
      const incoming = current.edges
        .filter((edge) => edge.target === id)
        .sort((a, b) => a.order - b.order)
      const media = incoming.filter(
        (edge) =>
          !edge.derived &&
          current.nodes.some(
            (node) =>
              node.id === edge.source &&
              (node.type === 'image' || node.type === 'video' || (script && node.type === 'text')),
          ),
      )
      if (
        sourceIds.length !== media.length ||
        new Set(sourceIds).size !== media.length ||
        sourceIds.some((source) => !media.some((edge) => edge.source === source))
      )
        return
      const sorted = sourceIds.map((source) => media.find((edge) => edge.source === source)!)
      let index = 0
      const orders = new Map(
        incoming.map((edge, order) => [media.includes(edge) ? sorted[index++].id : edge.id, order]),
      )
      finishHistory()
      commit({
        ...current,
        edges: current.edges.map((edge) =>
          edge.target === id ? { ...edge, order: orders.get(edge.id)! } : edge,
        ),
      })
    },
    selectAudioOutput(id: string, taskId: string, assetId: string) {
      if (!read().writable) return
      const task = images.read().tasks[taskId]
      const output =
        task?.kind === 'audio' && task.status === 'succeeded'
          ? task.audioOutputs?.find((o) => o.asset.id === assetId)
          : undefined
      const node = document.getState().nodes.find((n) => n.id === id)
      if (!output || node?.type !== 'audio' || images.read().nodeTasks[id] !== taskId) return
      finishHistory()
      commit(
        updateNode(document.getState(), id, (n) => ({
          ...n,
          data: { ...n.data, result: output.asset, outputSelection: { taskId, assetId } },
        })),
      )
    },
    setAudioMode(id: string, mode: NonNullable<CanvasNode['data']['audio']>['mode']) {
      if (!read().writable) return
      const current = document.getState()
      const node = current.nodes.find((n) => n.id === id)
      if (node?.type !== 'audio' || !['tts', 'music', 'soundEffect'].includes(mode)) return
      const audio = node.data.audio ?? { mode: 'tts' as const, drafts: {} }
      if (audio.mode === mode && node.data.audio) return
      const drafts = {
        ...audio.drafts,
        [audio.mode]: {
          prompt: node.data.prompt,
          promptParts: node.data.promptParts,
          generation: node.data.generation,
          voiceId: audio.voiceId,
        },
      }
      const draft = drafts[mode]
      delete drafts[mode]
      const model = read().catalog.find((m) => m.kind === 'audio' && m.audioMode === mode)
      finishHistory()
      commit(
        updateNode(current, id, (n) => ({
          ...n,
          data: {
            ...n.data,
            prompt: draft?.prompt ?? '',
            promptParts: draft?.promptParts,
            generation: draft?.generation ?? (model ? selectModel(undefined, model) : undefined),
            audio: { mode, drafts, ...(draft?.voiceId ? { voiceId: draft.voiceId } : {}) },
          },
        })),
      )
    },
    setAudioVoice(id: string, voice: { id: string; parameterValue?: string }, modelId: string) {
      if (!read().writable) return
      const node = document.getState().nodes.find((n) => n.id === id)
      const settings = node?.data.generation
      const model = getModel(settings?.modelId, read().catalog)
      if (
        node?.type !== 'audio' ||
        node.data.audio?.mode !== 'tts' ||
        !settings ||
        settings.modelId !== modelId ||
        !model?.supportsVoiceLibrary
      )
        return
      finishHistory()
      commit(
        updateNode(document.getState(), id, (n) => ({
          ...n,
          data: {
            ...n.data,
            audio: { ...n.data.audio!, voiceId: voice.id },
            generation: {
              ...settings,
              parameters: {
                ...settings.parameters,
                ...(voice.parameterValue ? { voice: voice.parameterValue } : {}),
              },
            },
          },
        })),
      )
    },
    insertDirectorExport(
      sourceId: string,
      expected: string,
      result: CanvasNode,
      director: NonNullable<CanvasNode['data']['director']>,
    ) {
      const state = document.getState(),
        source = state.nodes.find((n) => n.id === sourceId)
      if (
        !read().writable ||
        source?.type !== 'director' ||
        source.data.director?.updatedAt !== expected ||
        state.nodes.some((n) => n.id === result.id)
      )
        throw new Error('导演台版本或编辑资格已改变')
      if (state.nodes.length >= 1000 || state.edges.length >= 4000)
        throw new Error('画布节点或连线已达上限')
      finishHistory()
      commit(
        {
          nodes: [
            ...state.nodes.map((n) =>
              n.id === sourceId ? { ...n, data: { ...n.data, director } } : n,
            ),
            result,
          ],
          edges: [
            ...state.edges,
            {
              id: crypto.randomUUID(),
              source: sourceId,
              target: result.id,
              order: 0,
              derived: true,
            },
          ],
        },
        sourceId,
      )
    },
    setScriptView(id: string, view: NonNullable<CanvasNode['data']['scriptView']>) {
      const state = read()
      if (!state.writable) throw new Error('当前画布只读')
      if (state.nodes.find((n) => n.id === id)?.type !== 'script') throw new Error('脚本节点已删除')
      commit(
        updateNode(document.getState(), id, (node) => ({
          ...node,
          data: {
            ...node.data,
            scriptView: view,
            scriptAssets: scriptVersionAssets(node, state.nodes, view),
          },
        })),
      )
    },
    setScript(
      id: string,
      script: NonNullable<CanvasNode['data']['script']>,
      graph?: CanvasDocument,
      view?: NonNullable<CanvasNode['data']['scriptView']>,
    ) {
      const state = read()
      if (!state.writable) throw new Error('当前画布只读')
      if (state.nodes.find((n) => n.id === id)?.type !== 'script') throw new Error('脚本节点已删除')
      if (!readScriptDocument(script)) throw new Error('脚本超出保存限制，请减少镜头或文字')
      if (
        graph &&
        (state.nodes.length + graph.nodes.length > 1000 ||
          state.edges.length + graph.edges.length > 4000)
      )
        throw new Error('画布节点或连线数量已达上限')
      if (graph?.nodes.some((n) => state.nodes.some((existing) => existing.id === n.id)))
        throw new Error('节点已存在')
      const next = updateNode(document.getState(), id, (n) => ({
        ...n,
        data: {
          ...n.data,
          script,
          ...(view
            ? { scriptView: view, scriptAssets: scriptVersionAssets(n, state.nodes, view) }
            : {}),
        },
      }))
      commit(
        graph
          ? { nodes: [...next.nodes, ...graph.nodes], edges: [...next.edges, ...graph.edges] }
          : next,
      )
    },
    prepareImageBatch(id: string, requestId?: string) {
      const state = read(),
        node = state.nodes.find((n) => n.id === id),
        old = node?.data.imageBatch
      if (!state.writable || !node || !old) throw new Error('批量草稿不存在')
      if (old.requestId && old.nodeIds)
        return { requestId: old.requestId, nodeIds: old.nodeIds, count: old.count }
      const { graph, batch } = prepareBatch(state, node, old.count, state.catalog, requestId)
      finishHistory()
      const updated = updateNode(document.getState(), id, (n) => ({
        ...n,
        data: { ...n.data, imageBatch: batch },
      }))
      commit(
        { nodes: [...updated.nodes, ...graph.nodes], edges: [...updated.edges, ...graph.edges] },
        id,
      )
      return batch
    },
    setImageBatch(id: string, imageBatch: CanvasNode['data']['imageBatch']) {
      if (!read().writable) return
      finishHistory()
      commit(
        updateNode(document.getState(), id, (n) => ({ ...n, data: { ...n.data, imageBatch } })),
      )
    },
    setImageAnalysisModel(id: string, requestId: string, modelId: string, modelRevision: string) {
      const analysis = document.getState().nodes.find((node) => node.id === id)?.data.imageAnalysis
      if (!read().writable || !analysis || analysis.requestId !== requestId)
        throw new Error('反推节点已改变或不可编辑')
      finishHistory()
      commit(
        updateNode(document.getState(), id, (node) => ({
          ...node,
          data: { ...node.data, imageAnalysis: { ...analysis, modelId, modelRevision } },
        })),
      )
    },
    setImageStyle(
      id: string,
      imageStyle: NonNullable<CanvasNode['data']['imageStyle']>,
      name: string,
    ) {
      const s = read()
      if (!s.writable || s.nodes.find((n) => n.id === id)?.type !== 'text')
        throw new Error('风格节点不可编辑')
      finishHistory()
      commit(
        updateNode(document.getState(), id, (n) => ({
          ...n,
          name,
          data: { ...n.data, imageStyle },
        })),
      )
    },
    addImageEditor(position: { x: number; y: number }) {
      const id = crypto.randomUUID()
      const node: CanvasNode = {
        id,
        type: 'image',
        schemaVersion: 1,
        name: '图片编辑器',
        position,
        data: {
          text: '',
          prompt: '',
          imageEditor: {
            version: 1,
            width: 720,
            height: 480,
            background: '#ffffff',
            aspect: 'custom',
            elements: [],
          },
        },
      }
      commands.insertGraph({ nodes: [node], edges: [] }, id)
      return id
    },
    saveImageEditor(id: string, data: CanvasNode['data']) {
      const node = read().nodes.find((n) => n.id === id)
      if (!read().writable || node?.type !== 'image' || !node.data.imageEditor)
        throw new Error('图片编辑器不可写')
      finishHistory()
      commit(updateNode(document.getState(), id, (n) => ({ ...n, data })))
    },
    setCinemaLook(id: string, look: CanvasNode['data']['cinemaLook']) {
      const node = document.getState().nodes.find((item) => item.id === id)
      if (!canEditNode(id) || (node?.type !== 'image' && node?.type !== 'video')) return
      const { style, palette, video } = look ?? {}
      const cinemaLook =
        style || palette || video
          ? { ...(style && { style }), ...(palette && { palette }), ...(video && { video }) }
          : undefined
      if (cinemaLook && !isCinemaLook(cinemaLook, node.type)) return
      finishHistory()
      commit(
        updateNode(document.getState(), id, (item) => ({
          ...item,
          data: { ...item.data, cinemaLook },
        })),
      )
    },
    setImageRecipe(id: string, imageRecipe: CanvasNode['data']['imageRecipe']) {
      const node = document.getState().nodes.find((n) => n.id === id)
      if (!read().writable || node?.type !== 'image' || node.data.layerComposition) return
      finishHistory()
      commit(
        updateNode(document.getState(), id, (n) => ({ ...n, data: { ...n.data, imageRecipe } })),
      )
    },
    setDirector(id: string, director: NonNullable<CanvasNode['data']['director']>) {
      if (
        !read().writable ||
        document.getState().nodes.find((n) => n.id === id)?.type !== 'director'
      )
        return
      commit(updateNode(document.getState(), id, (n) => ({ ...n, data: { ...n.data, director } })))
    },
    setModel(id: string, modelId: string) {
      const model = getModel(modelId, read().catalog)
      const node = document.getState().nodes.find((n) => n.id === id)
      if (
        !node ||
        !model ||
        isTimelineNode(node) ||
        nodePolicies.get(node.type).modelKind !== model.kind ||
        (node.type === 'audio' && model.audioMode !== (node.data.audio?.mode ?? 'tts')) ||
        (node.data.generation?.modelId === modelId &&
          node.data.generation.templateRevision === model.revision)
      )
        return
      finishHistory()
      commit(
        updateNode(document.getState(), id, (n) => ({
          ...n,
          data: {
            ...n.data,
            ...(n.type === 'video' && n.data.authoring?.videoMode && !model.supportsSeedanceDraft
              ? { authoring: { ...n.data.authoring, videoMode: 'auto' as const } }
              : {}),
            ...(n.type === 'audio'
              ? {
                  audio: {
                    ...(n.data.audio ?? { mode: 'tts' as const, drafts: {} }),
                    voiceId: undefined,
                  },
                }
              : {}),
            generation: selectModel(n.data.generation, model),
          },
        })),
      )
    },
    setParameter(id: string, key: string, value: ParameterValue) {
      const catalog = read().catalog
      commit(
        updateNode(document.getState(), id, (node) => {
          const settings = node.data.generation
          const model = getModel(settings?.modelId, catalog)
          const field = model?.fields.find((f) => f.key === key)
          if (
            !settings ||
            !field ||
            model?.kind !== nodePolicies.get(node.type).modelKind ||
            !validValue(field, value) ||
            settings.parameters[key] === value
          )
            return node
          return {
            ...node,
            data: {
              ...node.data,
              generation: {
                ...settings,
                parameters: { ...settings.parameters, [key]: value },
              },
            },
          }
        }),
      )
    },
    directorBackground(id: string, source: string | CanvasNode) {
      const current = document.getState()
      if (!canEditNode(id) || current.nodes.find((n) => n.id === id)?.type !== 'director')
        throw new Error('导演台当前不可编辑')
      const existing = typeof source === 'string'
      if (!existing && current.nodes.length >= 1000) throw new Error('节点数量已达上限')
      const image = existing ? current.nodes.find((n) => n.id === source) : source
      if (image?.type !== 'image' || !image.data.result || image.data.layerComposition)
        throw new Error('需要可用图片')
      const base = {
        nodes: existing ? current.nodes : [...current.nodes, image],
        edges: current.edges.filter((e) => e.target !== id || e.derived),
      }
      if (!canConnect(base, image.id, id)) throw new Error('此图无法连接到导演台')
      finishHistory()
      commit(connectNodes(base, image.id, id))
      return image.data.result
    },
    connect(source: string, target: string) {
      const next = connectNodes(document.getState(), source, target)
      if (next === document.getState()) return
      finishHistory()
      commit(next)
    },
    removeNodes(ids: string[]) {
      finishHistory()
      commit(removeNodes(document.getState(), ids))
    },
    removeEdges(ids: string[]) {
      finishHistory()
      commit(removeEdges(document.getState(), ids))
    },
    paste(node: CanvasNode, position: CanvasNode['position']) {
      commands.pasteGraph({ nodes: [node], edges: [] }, position)
    },
    duplicate(id: string) {
      commands.duplicateMany([id])
    },
    undo() {
      if (!session.getState().writable) return
      finishHistory()
      const current = document.getState(),
        previous = current.past.at(-1)
      if (!previous) return
      const restoreIds = previous.nodes
        .filter(
          (n) =>
            !current.nodes.some((v) => v.id === n.id) &&
            !session.getState().knownNodeIds.includes(n.id) &&
            !session
              .getState()
              .locks.some(
                (l) => l.nodeId === n.id && l.sessionId === session.getState().collaborationSession,
              ),
        )
        .map((n) => n.id)
      if (session.getState().collaboration && restoreIds.length) {
        if (acquireLocks)
          void acquireLocks(restoreIds, true)
            .then(() => {
              if (!documentUnchanged(current)) throw new Error('画布已变化，请重试撤销')
              commands.undo()
            })
            .catch((e) =>
              session.setState({
                collaborationError: e instanceof Error ? e.message : '无法恢复节点',
              }),
            )
        return
      }
      if (
        session.getState().collaboration &&
        affected(current, previous).some((id) => !canEditNode(id))
      ) {
        if (acquireLocks)
          void acquireLocks(affected(current, previous).filter((id) => !canEditNode(id)))
            .then(() => {
              if (!documentUnchanged(current)) throw new Error('画布已变化，请重试撤销')
              commands.undo()
            })
            .catch((e) =>
              session.setState({ collaborationError: e instanceof Error ? e.message : '无法撤销' }),
            )
        return
      }
      document.setState({
        ...reconcile(previous),
        past: current.past.slice(0, -1),
        future: [snapshot(current), ...current.future].slice(0, 100),
      })
      session.setState({ selectedId: null, selectedIds: [] })
    },
    redo() {
      if (!session.getState().writable) return
      finishHistory()
      const current = document.getState(),
        next = current.future[0]
      if (!next) return
      const restoreIds = next.nodes
        .filter(
          (n) =>
            !current.nodes.some((v) => v.id === n.id) &&
            !session.getState().knownNodeIds.includes(n.id) &&
            !session
              .getState()
              .locks.some(
                (l) => l.nodeId === n.id && l.sessionId === session.getState().collaborationSession,
              ),
        )
        .map((n) => n.id)
      if (session.getState().collaboration && restoreIds.length) {
        if (acquireLocks)
          void acquireLocks(restoreIds, true)
            .then(() => {
              if (!documentUnchanged(current)) throw new Error('画布已变化，请重试重做')
              commands.redo()
            })
            .catch((e) =>
              session.setState({
                collaborationError: e instanceof Error ? e.message : '无法恢复节点',
              }),
            )
        return
      }
      if (
        session.getState().collaboration &&
        affected(current, next).some((id) => !canEditNode(id))
      ) {
        if (acquireLocks)
          void acquireLocks(affected(current, next).filter((id) => !canEditNode(id)))
            .then(() => {
              if (!documentUnchanged(current)) throw new Error('画布已变化，请重试重做')
              commands.redo()
            })
            .catch((e) =>
              session.setState({ collaborationError: e instanceof Error ? e.message : '无法重做' }),
            )
        return
      }
      document.setState({
        ...reconcile(next),
        past: [...current.past, snapshot(current)].slice(-100),
        future: current.future.slice(1),
      })
      session.setState({ selectedId: null, selectedIds: [] })
    },
  }
  return {
    canEditNode,
    setCollaborationGate(value: ((ids: string[], restore?: boolean) => Promise<void>) | undefined) {
      acquireLocks = value
    },
    document,
    session,
    images,
    timelineExports,
    cursors,
    commands,
    read,
    queryClient,
    modelsKey,
    receiveScriptAssets(receipts: SavedNode[]) {
      const byId = new Map(
        receipts.filter((n) => n.type === 'script').map((n) => [n.id, n.scriptAssets ?? []]),
      )
      if (!byId.size) return
      let changed = false
      const nodes = document.getState().nodes.map((node) => {
        const assets = byId.get(node.id)
        if (!node.data.script || !assets) return node
        const allowed = new Set([
          ...node.data.script.assets.flatMap((a) => (a.assetId ? [a.assetId] : [])),
          ...node.data.script.shots.flatMap((s) =>
            s.referenceFrame ? [s.referenceFrame.assetId] : [],
          ),
          ...node.data.script.shots.flatMap((s) =>
            Object.values(s.characterImages ?? {}).flatMap((binding) =>
              binding ? [binding.assetId] : [],
            ),
          ),
          ...(node.data.scriptView?.mediaVersions ?? []).map((v) => v.assetId),
        ])
        const merged = [
          ...new Map(
            [...(node.data.scriptAssets ?? []), ...assets]
              .filter((a) => allowed.has(a.id))
              .map((a) => [a.id, a]),
          ).values(),
        ]
        if (JSON.stringify(node.data.scriptAssets ?? []) === JSON.stringify(merged)) return node
        changed = true
        return { ...node, data: { ...node.data, scriptAssets: merged } }
      })
      // Authorized read metadata only. Never replace current input or create undo/save work.
      if (changed) document.setState({ nodes })
    },
    snapshot: () => serializeCanvas(read(), images.read().nodeTasks),
  }
}
