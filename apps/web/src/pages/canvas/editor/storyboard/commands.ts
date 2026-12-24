import type { CanvasDocument, CanvasNode } from '../document'
import type { GroupCommandHost } from '../groups/commands'
import { nodePolicies } from '../nodes/builtins'
import { memberIds } from '../groups/membership'
import { removeNodes } from '../commands'
import { layoutStoryboard, storyboardRatios, type StoryboardGrid } from './layout'

export function createStoryboardCommands(host: GroupCommandHost) {
  const change = (next: CanvasDocument, selectedId?: string | null) => {
    if (!host.read().writable) return
    if (next.nodes.length > 1000) throw new Error('画布节点数量已达上限')
    host.change(next, selectedId)
  }
  const get = (id: string) => {
    const state = host.read(),
      node = state.nodes.find((n) => n.id === id)
    if (!state.writable || !node || node.type !== 'storyboard') return null
    return { state, node }
  }
  const detach = (state: CanvasDocument, group: CanvasNode, ids: string[]) => {
    let y = group.position.y
    const width = nodePolicies.get(group.type).size(group, host.read().catalog).width
    return state.nodes.map((node) => {
      if (!ids.includes(node.id)) return node
      const position = { x: group.position.x + width + 128, y }
      y += nodePolicies.get(node.type).size(node, host.read().catalog).height + 48
      return { ...node, position }
    })
  }
  return {
    storyboardLayout(
      id: string,
      patch: Partial<Pick<StoryboardGrid, 'rows' | 'columns' | 'aspectRatio' | 'showNumbers'>>,
    ) {
      const value = get(id),
        current = value?.node.data.storyboard
      if (!value || !current) return
      const grid = { ...current, ...patch }
      if (
        !Number.isInteger(grid.rows) ||
        grid.rows < 1 ||
        grid.rows > 5 ||
        !Number.isInteger(grid.columns) ||
        grid.columns < 1 ||
        grid.columns > 5 ||
        !storyboardRatios.includes(grid.aspectRatio)
      )
        return
      const count = grid.rows * grid.columns
      const overflow = current.slots.slice(count).filter((v): v is string => !!v)
      grid.slots = Array.from({ length: count }, (_, i) => current.slots[i] ?? null)
      const group = { ...value.node, data: { ...value.node.data, storyboard: grid } }
      const nodes = detach(value.state, group, overflow)
      change({ nodes: layoutStoryboard(group, nodes), edges: value.state.edges })
    },
    swapStorySlots(id: string, from: number, to: number) {
      const value = get(id),
        grid = value?.node.data.storyboard
      if (
        !value ||
        !grid ||
        from === to ||
        !Number.isInteger(from) ||
        !Number.isInteger(to) ||
        from < 0 ||
        to < 0 ||
        from >= grid.slots.length ||
        to >= grid.slots.length
      )
        return
      const slots = [...grid.slots]
      ;[slots[from], slots[to]] = [slots[to], slots[from]]
      change({
        nodes: layoutStoryboard(
          { ...value.node, data: { ...value.node.data, storyboard: { ...grid, slots } } },
          value.state.nodes,
        ),
        edges: value.state.edges,
      })
    },
    detachStorySlot(id: string, slot: number, position?: CanvasNode['position']) {
      const value = get(id),
        grid = value?.node.data.storyboard,
        child = grid?.slots[slot]
      if (!value || !grid || !child) return
      const nodes = position
        ? value.state.nodes.map((node) => (node.id === child ? { ...node, position } : node))
        : detach(value.state, value.node, [child])
      const group = {
        ...value.node,
        data: {
          ...value.node.data,
          storyboard: { ...grid, slots: grid.slots.map((v, i) => (i === slot ? null : v)) },
        },
      }
      change({ nodes: layoutStoryboard(group, nodes), edges: value.state.edges }, child)
    },
    clearStorySlots(id: string, slot?: number) {
      const value = get(id),
        grid = value?.node.data.storyboard
      if (!value || !grid) return
      const removed = grid.slots
        .filter((_, i) => slot === undefined || slot === i)
        .filter((id): id is string => !!id)
      change(removeNodes(value.state, removed), id)
    },
    assignStorySlot(
      id: string,
      slot: number,
      imageId?: string,
      result?: CanvasNode['data']['result'],
    ) {
      const value = get(id),
        grid = value?.node.data.storyboard
      if (
        !value ||
        !grid ||
        !Number.isInteger(slot) ||
        slot < 0 ||
        slot >= grid.slots.length ||
        grid.slots[slot]
      )
        return
      if (!imageId && value.state.nodes.length >= 1000) throw new Error('画布最多支持 1000 个节点')
      if (result && !result.contentType.startsWith('image/')) throw new Error('请选择图片')
      const child = imageId
        ? value.state.nodes.find((n) => n.id === imageId)
        : {
            id: crypto.randomUUID(),
            type: 'image' as const,
            schemaVersion: 1 as const,
            name: `分镜 ${slot + 1}`,
            position: { x: 0, y: 0 },
            data: { text: '', prompt: '', result },
          }
      if (
        !child ||
        child.type !== 'image' ||
        value.state.nodes.some((n) => memberIds(n).includes(child.id))
      )
        throw new Error('请选择未分组的图片节点')
      const slots = [...grid.slots]
      slots[slot] = child.id
      const group = { ...value.node, data: { ...value.node.data, storyboard: { ...grid, slots } } }
      change({
        nodes: layoutStoryboard(group, imageId ? value.state.nodes : [...value.state.nodes, child]),
        edges: value.state.edges,
      })
    },
  }
}
