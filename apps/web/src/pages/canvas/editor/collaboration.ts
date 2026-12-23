import type { CanvasSnapshot, SavedEdge, SavedNode } from '@/types/canvas'
const fields = ['name', 'position', 'size', 'zIndex', 'data'] as const
const equal = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a, (_, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => x.localeCompare(y)))
      : v,
  ) ===
  JSON.stringify(b, (_, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => x.localeCompare(y)))
      : v,
  )
export function mergeCollaboration(
  base: CanvasSnapshot,
  local: CanvasSnapshot,
  remote: CanvasSnapshot,
): CanvasSnapshot {
  const nodes = new Map(remote.nodes.map((n) => [n.id, n]))
  const before = new Map(base.nodes.map((n) => [n.id, n]))
  const current = new Map(local.nodes.map((n) => [n.id, n]))
  for (const n of local.nodes) {
    const old = before.get(n.id),
      server = nodes.get(n.id)
    if (!old) {
      if (
        server &&
        !equal(
          fields.map((k) => server[k]),
          fields.map((k) => n[k]),
        )
      )
        throw new Error('节点身份发生冲突')
      nodes.set(n.id, server ?? n)
      continue
    }
    const changed = fields.filter((k) => !equal(n[k], old[k]))
    if (!changed.length) continue
    if (!server) throw new Error('正在编辑的节点已删除')
    for (const k of changed)
      if (!equal(server[k], old[k]) && !equal(server[k], n[k]))
        throw new Error('节点已有更新，本地草稿已保留')
    nodes.set(n.id, {
      ...server,
      ...Object.fromEntries(changed.map((k) => [k, n[k]])),
    } as SavedNode)
  }
  for (const [id, old] of before)
    if (!current.has(id)) {
      const server = nodes.get(id)
      if (
        server &&
        !equal(
          fields.map((k) => server[k]),
          fields.map((k) => old[k]),
        )
      )
        throw new Error('待删除节点已有更新')
      nodes.delete(id)
    }
  const edgeValue = (e: SavedEdge) => ({ ...e, version: undefined })
  const edges = new Map(remote.edges.map((e) => [e.id, e]))
  const prior = new Map(base.edges.map((e) => [e.id, e]))
  const present = new Set(local.edges.map((e) => e.id))
  for (const e of local.edges) {
    const old = prior.get(e.id),
      server = edges.get(e.id)
    if (old && equal(edgeValue(old), edgeValue(e))) continue
    if (
      server &&
      (!old || !equal(edgeValue(server), edgeValue(old))) &&
      !equal(edgeValue(server), edgeValue(e))
    )
      throw new Error('连线已有更新')
    if (old && !server) throw new Error('正在修改的连线已删除')
    if (!nodes.has(e.source) || !nodes.has(e.target)) throw new Error('连线节点已删除')
    edges.set(e.id, e)
  }
  for (const [id, old] of prior)
    if (!present.has(id)) {
      const server = edges.get(id)
      if (server && !equal(edgeValue(old), edgeValue(server))) throw new Error('待删除连线已有更新')
      edges.delete(id)
    }
  if (local.name !== base.name && remote.name !== base.name && local.name !== remote.name)
    throw new Error('画布名称已有更新')
  return {
    name: local.name !== base.name ? local.name : remote.name,
    viewport: local.viewport,
    nodes: [...nodes.values()],
    edges: [...edges.values()],
  }
}
export const sameCanvasNode = (a: SavedNode | undefined, b: SavedNode | undefined) =>
  !!a &&
  !!b &&
  equal(
    fields.map((k) => a[k]),
    fields.map((k) => b[k]),
  )
