import type { CanvasDocument, CanvasNode } from '../document'
import type { ModelTemplate } from '@opengencanvas/client/lib/models/parameters'
import { nodePolicies } from '../nodes/builtins'
import { defaultGroupColor, groupColors } from './policy'
import { arrangeSelection, type SelectionLayout } from '../selection'
import { canConvertToStoryboard, isContainer, memberIds } from './membership'
import { defaultStoryboard, layoutStoryboard } from '../storyboard/layout'

export type GroupCommandHost = {
  read: () => CanvasDocument & { writable: boolean; catalog: ModelTemplate[] }
  change: (next: CanvasDocument, selectedId?: string | null) => void
}
export function groupBounds(nodes: CanvasNode[], catalog: ModelTemplate[]) {
  const x = Math.min(...nodes.map((n) => n.position.x)) - 48
  const y = Math.min(...nodes.map((n) => n.position.y)) - 48
  const right =
    Math.max(...nodes.map((n) => n.position.x + nodePolicies.get(n.type).size(n, catalog).width)) +
    48
  const bottom =
    Math.max(...nodes.map((n) => n.position.y + nodePolicies.get(n.type).size(n, catalog).height)) +
    48
  return { position: { x, y }, size: { width: right - x, height: bottom - y } }
}
export function createGroupCommands(host: GroupCommandHost) {
  const change = (next: CanvasDocument, selectedId?: string | null) => {
    if (!host.read().writable) return
    if (next.nodes.length > 1000 || next.edges.length > 4000)
      throw new Error('画布节点或连线数量已达上限')
    host.change(next, selectedId)
  }
  const get = (id: string) => {
    const state = host.read(),
      node = state.nodes.find((n) => n.id === id)
    if (!state.writable || !node || !isContainer(node)) return null
    return { state, node }
  }
  const replace = (id: string, mutate: (node: CanvasNode) => CanvasNode) => {
    const value = get(id)
    if (!value) return
    change({
      nodes: value.state.nodes.map((node) => (node.id === id ? mutate(node) : node)),
      edges: value.state.edges,
    })
  }
  return {
    group(ids: string[], mode: 'free' | 'grid' = 'free') {
      const state = host.read()
      if (!state.writable) return
      const nodes = state.nodes.filter((node) => ids.includes(node.id))
      const claimed = new Set(state.nodes.flatMap(memberIds))
      if (
        !nodes.length ||
        (mode === 'grid' && nodes.length < 2) ||
        nodes.some((node) => isContainer(node) || claimed.has(node.id))
      )
        throw new Error('请选择至少两个未分组节点')
      const bounds = groupBounds(nodes, state.catalog)
      if (bounds.size.width > 32768 || bounds.size.height > 32768)
        throw new Error('分组范围过大，请先排列节点')
      const group: CanvasNode = {
        id: crypto.randomUUID(),
        type: 'group',
        schemaVersion: 1,
        name: '分组',
        ...bounds,
        data: {
          text: '',
          prompt: '',
          group: { members: nodes.map((n) => n.id), color: defaultGroupColor },
        },
      }
      if (mode === 'grid') {
        if (nodes.length > 25 || nodes.some((node) => node.type !== 'image'))
          throw new Error('分镜组需要 2–25 个图片节点')
        const members = [...nodes].sort(
          (a, b) => a.position.y - b.position.y || a.position.x - b.position.x,
        )
        const columns = Math.max(2, Math.ceil(Math.sqrt(members.length)))
        const grid = defaultStoryboard(Math.max(2, Math.ceil(members.length / columns)), columns)
        grid.slots = grid.slots.map((_, index) => members[index]?.id ?? null)
        group.type = 'storyboard'
        group.name = '分镜组'
        group.data = { text: '', prompt: '', storyboard: grid }
      }
      const next = [...state.nodes, group]
      change(
        { nodes: mode === 'grid' ? layoutStoryboard(group, next) : next, edges: state.edges },
        group.id,
      )
    },
    ungroup(id: string) {
      const value = get(id)
      if (!value) return
      let nodes = value.state.nodes
      if (value.node.type === 'storyboard') {
        const members = nodes.filter((node) => memberIds(value.node).includes(node.id))
        // Restore natural dimensions without overlapping cells when dissolving a storyboard.
        const positions = arrangeSelection(members, 'grid', value.state.catalog)
        nodes = nodes.map((node) =>
          positions[node.id] ? { ...node, position: positions[node.id] } : node,
        )
      }
      change({ nodes: nodes.filter((node) => node.id !== id), edges: value.state.edges }, null)
    },
    convertGroup(id: string) {
      const value = get(id)
      if (!value) return
      const { state, node } = value
      const members = state.nodes
        .filter((n) => memberIds(node).includes(n.id))
        .sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x)
      const newId = crypto.randomUUID()
      if (node.type === 'group') {
        if (!canConvertToStoryboard(state.nodes, node))
          throw new Error('分镜组需要 1–25 个图片节点')
        const columns = Math.max(2, Math.ceil(Math.sqrt(members.length)))
        const grid = {
          ...defaultStoryboard(Math.max(2, Math.ceil(members.length / columns)), columns),
        }
        grid.slots = grid.slots.map((_, i) => members[i]?.id ?? null)
        const group: CanvasNode = {
          ...node,
          id: newId,
          type: 'storyboard',
          name: '分镜组',
          data: { text: '', prompt: '', storyboard: grid },
        }
        change(
          {
            nodes: layoutStoryboard(group, [...state.nodes.filter((n) => n.id !== id), group]),
            edges: state.edges,
          },
          newId,
        )
      } else {
        const positions = arrangeSelection(members, 'grid', state.catalog)
        const restored = members.map((n) => ({ ...n, position: positions[n.id] ?? n.position }))
        const group: CanvasNode = {
          ...node,
          id: newId,
          type: 'group',
          name: '分组',
          ...(restored.length ? groupBounds(restored, state.catalog) : {}),
          data: {
            text: '',
            prompt: '',
            group: { members: members.map((n) => n.id), color: defaultGroupColor },
          },
        }
        change(
          {
            nodes: [
              ...state.nodes
                .filter((n) => n.id !== id)
                .map((n) => restored.find((r) => r.id === n.id) ?? n),
              group,
            ],
            edges: state.edges,
          },
          newId,
        )
      }
    },
    setGroupColor(id: string, color: string) {
      if (!groupColors.some((value) => value === color)) return
      replace(id, (node) =>
        node.data.group
          ? {
              ...node,
              data: {
                ...node.data,
                group: { ...node.data.group, color: color as (typeof groupColors)[number] },
              },
            }
          : node,
      )
    },
    resizeGroup(
      id: string,
      position: CanvasNode['position'],
      size: NonNullable<CanvasNode['size']>,
    ) {
      if (
        ![position.x, position.y, size.width, size.height].every(Number.isFinite) ||
        size.width < 100 ||
        size.height < 100 ||
        size.width > 32768 ||
        size.height > 32768
      )
        return
      replace(id, (node) => (node.type === 'group' ? { ...node, position, size } : node))
    },
    arrangeGroup(id: string, layout: SelectionLayout) {
      const value = get(id)
      if (!value || value.node.type !== 'group') return
      const ids = memberIds(value.node),
        members = value.state.nodes.filter((n) => ids.includes(n.id))
      if (!members.length) return
      const positions = arrangeSelection(members, layout, value.state.catalog)
      const nodes = value.state.nodes.map((n) =>
        positions[n.id] ? { ...n, position: positions[n.id] } : n,
      )
      const bounds = groupBounds(
        nodes.filter((n) => ids.includes(n.id)),
        value.state.catalog,
      )
      if (bounds.size.width > 32768 || bounds.size.height > 32768)
        throw new Error('排列后的分组范围过大，请减少成员或改用宫格排列')
      change({
        nodes: nodes.map((n) => (n.id === id ? { ...n, ...bounds } : n)),
        edges: value.state.edges,
      })
    },
  }
}
