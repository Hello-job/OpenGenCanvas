import { describe, expect, it } from 'vitest'
import { arrangeCanvas } from '@/pages/canvas/editor/arrangement'
import type { CanvasDocument, CanvasNode } from '@/pages/canvas/editor/document'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import { canvasDiff } from '@/pages/canvas/editor/persistence'

function node(id: string, x = 0, y = 0, width = 350, height = 180): CanvasNode {
  return {
    id,
    type: 'image',
    schemaVersion: 1,
    name: id,
    position: { x, y },
    size: { width, height },
    data: { text: '', prompt: '' },
  }
}

function graph(nodes: CanvasNode[], connections: string[][] = []): CanvasDocument {
  return {
    nodes,
    edges: connections.map(([source, target], order) => ({
      id: `edge-${order}`,
      source,
      target,
      order,
    })),
  }
}

describe('whole canvas arrangement', () => {
  it('places every dependency left to right, including shortcuts and multiple parents', () => {
    const document = graph(
      [node('end', -400, 0), node('middle', 700, 100), node('root', 900, 200)],
      [
        ['root', 'end'],
        ['root', 'middle'],
        ['middle', 'end'],
      ],
    )
    const positions = arrangeCanvas(document, [])
    for (const edge of document.edges)
      expect(positions[edge.source].x + 350).toBeLessThan(positions[edge.target].x)
    expect(new Set(Object.values(positions).map((position) => position.y)).size).toBe(1)
    expect(document.nodes[0].position).toEqual({ x: -400, y: 0 })
  })

  it('stacks all peers top to bottom without wrapping, allowing different node sizes', () => {
    const peers = Array.from({ length: 7 }, (_, index) =>
      node(`peer-${index}`, 900 - index * 30, index * 50, 250, 120 + index * 40),
    )
    const document = graph(
      [node('root', 200, 500, 700), ...[...peers].reverse()],
      peers.map((peer) => ['root', peer.id]),
    )
    const positions = arrangeCanvas(document, [])
    for (const peer of peers) {
      expect(positions[peer.id].x).toBeGreaterThan(positions.root.x + 700)
      expect(positions[peer.id].x).toBe(positions[peers[0].id].x)
    }
    peers.slice(1).forEach((peer, index) => {
      const previous = peers[index]
      expect(positions[peer.id].y).toBeGreaterThan(positions[previous.id].y + previous.size!.height)
    })
  })

  it('centers an uneven-height branch on its parent and leaves room between columns', () => {
    const parent = node('parent', 0, 0, 480, 270)
    const children = [node('small', 700, 0, 350, 180), node('large', 700, 300, 900, 700)]
    const document = graph(
      [parent, ...children],
      children.map((child) => [parent.id, child.id]),
    )
    const positions = arrangeCanvas(document, [])
    const top = positions.small.y
    const bottom = positions.large.y + children[1].size!.height
    expect(positions.parent.y + parent.size!.height / 2).toBe((top + bottom) / 2)
    expect(positions.large.y - positions.small.y - children[0].size!.height).toBeGreaterThanOrEqual(
      96,
    )
    for (const child of children)
      expect(
        positions[child.id].x - positions.parent.x - parent.size!.width,
      ).toBeGreaterThanOrEqual(160)
  })

  it('centers each parent in an unbalanced tree instead of aligning a whole column at the top', () => {
    const document = graph(
      [
        node('root'),
        node('a', 500, 0),
        node('b', 500, 500),
        node('c', 1000, 0),
        node('d', 1000, 250),
        node('e', 1000, 500),
      ],
      [
        ['root', 'a'],
        ['root', 'b'],
        ['a', 'c'],
        ['a', 'd'],
        ['b', 'e'],
      ],
    )
    const positions = arrangeCanvas(document, [])
    for (const [parent, first, last] of [
      ['root', 'a', 'b'],
      ['a', 'c', 'd'],
      ['b', 'e', 'e'],
    ])
      expect(positions[parent].y + 90).toBe((positions[first].y + positions[last].y + 180) / 2)
    expect(positions.a.y + 180 + 96).toBeLessThanOrEqual(positions.b.y)
    expect(
      arrangeCanvas(
        {
          ...document,
          nodes: document.nodes.map((item) => ({ ...item, position: positions[item.id] })),
        },
        [],
      ),
    ).toEqual(positions)
  })

  it('aligns a chain by node centers and centers a shared output between its parents', () => {
    const chain = graph(
      [node('root', 0, 0, 350, 500), node('middle', 500, 0, 700, 100), node('end', 1500, 0)],
      [
        ['root', 'middle'],
        ['middle', 'end'],
      ],
    )
    const positions = arrangeCanvas(chain, [])
    const centers = chain.nodes.map((item) => positions[item.id].y + item.size!.height / 2)
    expect(new Set(centers).size).toBe(1)
    const merge = arrangeCanvas(
      graph(
        [node('a'), node('b', 0, 400), node('output', 500)],
        [
          ['a', 'output'],
          ['b', 'output'],
        ],
      ),
      [],
    )
    expect(merge.output.y + 90).toBe((merge.a.y + merge.b.y + 180) / 2)
  })

  it('keeps a dense graph with mixed sizes separated and stable across repeated arrangement', () => {
    const nodes = Array.from({ length: 18 }, (_, index) =>
      node(
        `node-${index}`,
        Math.floor(index / 3) * 500,
        (index % 3) * 450 + 0.1,
        201 + index * 17,
        123 + index * 43,
      ),
    )
    const connections = nodes.slice(3).flatMap((item, index) => [
      [nodes[index].id, item.id],
      [nodes[Math.floor(index / 3) * 3 + ((index + 1) % 3)].id, item.id],
    ])
    const document = graph(nodes, connections)
    const positions = arrangeCanvas(document, [])
    for (const [source, target] of connections) {
      const parent = nodes.find((item) => item.id === source)!
      expect(positions[target].x - positions[source].x - parent.size!.width).toBeGreaterThanOrEqual(
        160,
      )
    }
    for (let start = 0; start < nodes.length; start += 3) {
      const ordered = nodes
        .slice(start, start + 3)
        .sort((a, b) => positions[a.id].y - positions[b.id].y)
      for (let offset = 1; offset < 3; offset++) {
        const previous = ordered[offset - 1]
        const current = ordered[offset]
        expect(
          positions[current.id].y - positions[previous.id].y - previous.size!.height,
        ).toBeGreaterThanOrEqual(96 - 1e-6)
      }
    }
    expect(
      arrangeCanvas(
        {
          ...document,
          nodes: nodes.map((item) => ({ ...item, position: positions[item.id] })),
        },
        [],
      ),
    ).toEqual(positions)
  })

  it('separates unrelated families even when their previous positions are interleaved', () => {
    const a = [node('a', 0, 0), node('a1', 500, 0), node('a2', 500, 200)]
    const b = [node('b', 0, 300), node('b1', 500, 100), node('b2', 500, 300)]
    const positions = arrangeCanvas(
      graph(
        [...a, ...b],
        [
          ['a', 'a1'],
          ['a', 'a2'],
          ['b', 'b1'],
          ['b', 'b2'],
        ],
      ),
      [],
    )
    expect(Math.max(...a.map((item) => positions[item.id].y + item.size!.height))).toBeLessThan(
      Math.min(...b.map((item) => positions[item.id].y)),
    )
    expect(positions.a.x).toBe(positions.b.x)
    expect(positions.a1.x).toBe(positions.b1.x)
  })

  it('keeps each parent’s descendants together inside one connected tree', () => {
    const document = graph(
      [
        node('root'),
        node('a', 500, 0),
        node('b', 500, 400),
        node('a1', 1000, 0),
        node('b1', 1000, 100),
        node('a2', 1000, 200),
        node('b2', 1000, 300),
      ],
      [
        ['root', 'a'],
        ['root', 'b'],
        ['a', 'a1'],
        ['a', 'a2'],
        ['b', 'b1'],
        ['b', 'b2'],
      ],
    )
    const positions = arrangeCanvas(document, [])
    expect(Math.max(positions.a1.y, positions.a2.y) + 180).toBeLessThan(
      Math.min(positions.b1.y, positions.b2.y),
    )
    const references = {
      ...document,
      edges: graph(
        [],
        [
          ['root', 'a1'],
          ['root', 'b1'],
          ['root', 'a2'],
          ['root', 'b2'],
        ],
      ).edges.map((edge) => ({ ...edge, id: `reference-${edge.id}` })),
    }
    expect(
      arrangeCanvas({ ...document, edges: [...document.edges, ...references.edges] }, []),
    ).toEqual(positions)
  })

  it('uses fixed left edges for every level and keeps all source nodes in the first column', () => {
    const document = graph(
      [
        node('root', 0, 0),
        node('other-root', 0, 400, 500),
        node('small', 1000, 0, 200),
        node('wide', 1000, 400, 900),
        node('output', 2500, 0),
      ],
      [
        ['root', 'small'],
        ['root', 'wide'],
        ['small', 'output'],
        ['wide', 'output'],
        ['other-root', 'output'],
      ],
    )
    const positions = arrangeCanvas(document, [])
    expect(positions.root.x).toBe(0)
    expect(positions['other-root'].x).toBe(0)
    expect(positions.small.x).toBe(660)
    expect(positions.wide.x).toBe(660)
    expect(positions.output.x).toBe(1720)
  })

  it.each([1, 5, 6, 11])('puts %i standalone nodes in separate rows of at most five', (count) => {
    const standalone = Array.from({ length: count }, (_, index) =>
      node(`alone-${index}`, index * 50, 1000, 200 + index * 30, 100 + index * 20),
    )
    const document = graph(
      [node('root', 0, 0), node('output', 500, 0), ...standalone],
      [['root', 'output']],
    )
    const positions = arrangeCanvas(document, [])
    expect(positions[standalone[0].id].y).toBeGreaterThan(positions.root.y + 180)
    expect(positions[standalone[0].id].x).toBe(positions.root.x)
    for (let start = 0; start < count; start += 5) {
      const row = standalone.slice(start, start + 5)
      expect(new Set(row.map((item) => positions[item.id].y)).size).toBe(1)
      row.slice(1).forEach((item, index) => {
        const previous = row[index]
        expect(positions[item.id].x).toBeGreaterThan(
          positions[previous.id].x + previous.size!.width,
        )
      })
      for (const previous of standalone.slice(Math.max(0, start - 5), start))
        expect(positions[row[0].id].y).toBeGreaterThan(
          positions[previous.id].y + previous.size!.height,
        )
    }
    const arranged = {
      ...document,
      nodes: document.nodes.map((item) => ({ ...item, position: positions[item.id] })),
    }
    expect(arrangeCanvas(arranged, [])).toEqual(positions)
  })

  it('arranges a canvas with only standalone nodes and leaves empty/single canvases alone', () => {
    expect(arrangeCanvas(graph([]), [])).toEqual({})
    expect(arrangeCanvas(graph([node('only')]), [])).toEqual({})
    const nodes = Array.from({ length: 6 }, (_, index) => node(`node-${index}`, index, -40))
    const positions = arrangeCanvas(graph(nodes), [])
    expect(positions['node-0']).toEqual({ x: 0, y: -40 })
    expect(positions['node-4'].y).toBe(-40)
    expect(positions['node-5'].x).toBe(0)
    expect(positions['node-5'].y).toBeGreaterThan(140)
  })

  it.each(['free', 'grid'] as const)(
    'keeps %s containers rigid and follows external connections through their members',
    (mode) => {
      const editor = createCanvasEditor()
      for (const position of [
        { x: 800, y: 100 },
        { x: 1300, y: 200 },
        { x: 0, y: 0 },
      ])
        editor.commands.add('image', position)
      const [a, b, output] = editor.read().nodes
      editor.commands.group([a.id, b.id], mode)
      const group = editor.read().nodes.at(-1)!
      editor.commands.connect(b.id, output.id)
      editor.commands.selectMany([a.id, group.id])
      editor.document.setState({ past: [], future: [] })
      const before = editor.snapshot()
      const members = editor.read().nodes.filter((item) => item.id === a.id || item.id === b.id)
      editor.commands.arrangeCanvas()
      const after = editor.snapshot()
      const find = (id: string) => editor.read().nodes.find((item) => item.id === id)!
      expect(find(group.id).position.x + group.size!.width).toBeLessThan(find(output.id).position.x)
      for (const member of members)
        expect({
          x: find(member.id).position.x - find(group.id).position.x,
          y: find(member.id).position.y - find(group.id).position.y,
        }).toEqual({
          x: member.position.x - group.position.x,
          y: member.position.y - group.position.y,
        })
      expect(editor.read().selectedIds).toEqual([a.id, group.id])
      expect(editor.read().past).toHaveLength(1)
      const batch = canvasDiff(before, after, { sessionId: crypto.randomUUID(), generation: 1 }, 1)!
      expect(batch.nodes.create).toHaveLength(0)
      expect(batch.nodes.delete).toHaveLength(0)
      expect(batch.nodes.update).toHaveLength(4)
      expect(batch.edges).toEqual({ create: [], update: [], delete: [] })
      editor.commands.arrangeCanvas()
      expect(editor.read().past).toHaveLength(1)
      editor.commands.undo()
      expect(editor.snapshot()).toEqual(before)
      editor.commands.redo()
      expect(editor.snapshot()).toEqual(after)
      editor.commands.undo()
      editor.commands.setWritable(false)
      editor.commands.arrangeCanvas()
      expect(editor.snapshot()).toEqual(before)
    },
  )

  it('keeps all nodes when collapsing a group produces a cycle', () => {
    const group: CanvasNode = {
      ...node('group'),
      type: 'group',
      data: { text: '', prompt: '', group: { members: ['a', 'c'], color: '#9ca3af' } },
    }
    const positions = arrangeCanvas(
      graph(
        [node('a'), node('b'), node('c'), group],
        [
          ['a', 'b'],
          ['b', 'c'],
        ],
      ),
      [],
    )
    expect(Object.keys(positions).sort()).toEqual(['b', 'group'])
    expect(positions.b).not.toEqual(positions.group)
  })

  it.each(['free', 'grid'] as const)(
    'does not drift fractional %s member positions when arranging twice',
    (mode) => {
      const editor = createCanvasEditor()
      editor.commands.add('image', { x: 800.1, y: 100.3 })
      editor.commands.add('image', { x: 1300.7, y: 200.9 })
      editor.commands.add('image', { x: 0.1, y: 0.3 })
      const [a, b, output] = editor.read().nodes
      editor.commands.group([a.id, b.id], mode)
      editor.commands.connect(b.id, output.id)
      editor.document.setState({ past: [], future: [] })
      editor.commands.arrangeCanvas()
      const arranged = editor.snapshot()
      editor.commands.arrangeCanvas()
      expect(editor.snapshot()).toEqual(arranged)
      expect(editor.read().past).toHaveLength(1)
    },
  )
})
