import { describe, expect, it } from 'vitest'
import fixture from '@tests/fixtures/director.json'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import {
  readDirectorDocument,
  runtimeDirectorProject,
  storedDirectorProject,
} from '@/pages/canvas/director/scene/document'
import { canvasDiff } from '@/pages/canvas/editor/persistence'
import { nodePolicies } from '@/pages/canvas/editor/nodes/builtins'
import { useDirectorDeskSessionStore as session } from '@/pages/canvas/director/store/director-session'
import { canConnect } from '@/pages/canvas/editor/document'

describe('director persistence boundary', () => {
  it('initializes a reserved runtime after the previous editor became non-editable', () => {
    const id = crypto.randomUUID()
    session.setState({ activeNodeId: id, project: null, editable: false })
    try {
      session.getState().open(id, runtimeDirectorProject(readDirectorDocument(fixture)!))
      expect(session.getState().project?.objects.length).toBeGreaterThan(0)
      const before = session.getState().project
      session.getState().addProp('chair')
      expect(session.getState().project).toEqual(before)
    } finally {
      session.getState().close()
      session.setState({ editable: true })
    }
  })
  it('groups a transform gesture and prevents scene undo from crossing a newly applied result', () => {
    const director = runtimeDirectorProject(readDirectorDocument(fixture)!)
    session.getState().open('history', director)
    try {
      const original = session.getState().project
      const objectId = director.objects[0].id
      session.getState().setHistoryGesture(true)
      session.getState().updateObject(objectId, { position: [1, 2, 3] })
      session.getState().updateObject(objectId, { position: [3, 2, 1] })
      session.getState().setHistoryGesture(false)
      const edited = session.getState().project
      session.getState().undo()
      expect(session.getState().project).toBe(original)
      session.getState().redo()
      expect(session.getState().project).toBe(edited)
      session.setState({ editable: false })
      session.getState().undo()
      expect(session.getState().project).toBe(edited)
      session.setState({ editable: true, project: structuredClone(director) })
      const applied = session.getState().project
      session.getState().undo()
      expect(session.getState().project).toBe(applied)
      session.getState().updateScene({ gridVisible: !director.scene.gridVisible })
      session.getState().undo()
      expect(session.getState().project).toBe(applied)
      expect(session.getState().history.past).toHaveLength(0)
    } finally {
      session.getState().close()
      session.setState({ editable: true })
    }
  })
  it('round-trips local output receipts atomically with their result node and clears them on copy', () => {
    const editor = createCanvasEditor()
    editor.commands.add('director', { x: 0, y: 0 })
    const source = editor.read().nodes[0]
    const outputId = crypto.randomUUID()
    const director = {
      ...readDirectorDocument(fixture)!,
      generation: {
        requestId: crypto.randomUUID(),
        modelId: crypto.randomUUID(),
        modelRevision: 'v1',
        documentUpdatedAt: fixture.updatedAt,
        prompt: '截图',
        status: 'applied' as const,
        outputs: [
          {
            id: outputId,
            kind: 'image' as const,
            cameraId: 'camera-1',
            documentUpdatedAt: fixture.updatedAt,
            status: 'pending' as const,
          },
        ],
      },
    }
    expect(readDirectorDocument(director)).toEqual(director)
    editor.commands.setDirector(source.id, director)
    const before = editor.snapshot()
    editor.commands.insertDirectorExport(
      source.id,
      director.updatedAt,
      {
        id: outputId,
        type: 'image',
        schemaVersion: 1,
        name: '机位截图',
        position: { x: 500, y: 0 },
        data: { text: '', prompt: '' },
      },
      {
        ...director,
        generation: {
          ...director.generation,
          outputs: [{ ...director.generation.outputs[0], status: 'applied' }],
        },
      },
    )
    const diff = canvasDiff(
      before,
      editor.snapshot(),
      { sessionId: crypto.randomUUID(), generation: 1 },
      1,
    )!
    expect(diff.nodes.create[0].id).toBe(outputId)
    expect(diff.nodes.update).toHaveLength(1)
    expect(diff.edges.create[0].target).toBe(outputId)
    expect(editor.read().nodes[0].data.director?.generation?.outputs?.[0].status).toBe('applied')
    expect(
      nodePolicies.get('director').clipboard(editor.read().nodes[0].data, [])?.director?.generation,
    ).toBeUndefined()
  })
  it.each(['pending', 'applied'] as const)(
    'round-trips %s generation identity and its frozen source timestamp with the node prompt',
    (status) => {
      const editor = createCanvasEditor()
      editor.commands.add('director', { x: 0, y: 0 })
      const id = editor.read().nodes[0].id
      const doc = readDirectorDocument(fixture)!
      const generation = {
        requestId: crypto.randomUUID(),
        modelId: crypto.randomUUID(),
        modelRevision: 'fixture-v1',
        documentUpdatedAt: doc.updatedAt,
        prompt: '街角，两个人与一张长椅',
        status,
      }
      const generated = { ...doc, generation }
      expect(readDirectorDocument(generated)).toEqual(generated)
      editor.commands.edit(id, '保留下一轮尚未提交的输入')
      editor.commands.setDirector(id, generated)
      const restored = createCanvasEditor()
      restored.commands.load(editor.snapshot())
      const node = restored.read().nodes[0]
      expect(node.data.prompt).toBe('保留下一轮尚未提交的输入')
      expect(node.data.director?.generation).toEqual(generation)
      expect(node.data.director?.generation?.prompt).not.toBe(node.data.prompt)
      const copied = nodePolicies.get('director').clipboard(node.data, [])
      expect(copied?.prompt).toBe(node.data.prompt)
      expect(copied?.director?.project).toEqual(generated.project)
      expect(copied?.director?.generation).toBeUndefined()
    },
  )
  it('rejects incomplete, invalid or credential-bearing generation metadata', () => {
    const doc = readDirectorDocument(fixture)!
    const generation = {
      requestId: crypto.randomUUID(),
      modelId: crypto.randomUUID(),
      modelRevision: 'fixture-v1',
      documentUpdatedAt: doc.updatedAt,
      prompt: '街角场景',
      status: 'pending',
    }
    const { documentUpdatedAt: _timestamp, ...missingTimestamp } = generation
    expect(readDirectorDocument({ ...doc, generation: missingTimestamp })).toBeNull()
    expect(
      readDirectorDocument({ ...doc, generation: { ...generation, status: 'succeeded' } }),
    ).toBeNull()
    expect(
      readDirectorDocument({ ...doc, generation: { ...generation, apiKey: 'secret' } }),
    ).toBeNull()
    expect(readDirectorDocument({ ...doc, generation: { ...generation, prompt: 42 } })).toBeNull()
  })
  it('persists ordinary editor actions after optional fields have been cleared', () => {
    const doc = readDirectorDocument(fixture)!
    const runtime = runtimeDirectorProject(doc)
    runtime.scene.panoramaAssetId = undefined
    runtime.scene.panoramaUrl = undefined
    session.getState().open(crypto.randomUUID(), runtime)
    try {
      session.getState().addProp('chair')
      session.getState().addCamera('current-view')
      session.getState().duplicateObject('character-a')
      const project = storedDirectorProject(session.getState().project!)
      expect(readDirectorDocument({ ...doc, project })).not.toBeNull()
      expect(project.objects.some((o) => o.propModelId === 'chair')).toBe(true)
      expect(project.scene).not.toHaveProperty('panoramaAssetId')
    } finally {
      session.getState().close()
    }
  })
  it('preserves paths, clips and poses while excluding all transient URLs', () => {
    const doc = readDirectorDocument(fixture)!
    expect(doc).not.toBeNull()
    const runtime = runtimeDirectorProject(doc)
    runtime.scene.panoramaUrl = 'https://private.example.test/image'
    expect(storedDirectorProject(runtime)).toEqual(doc.project)
    expect(
      readDirectorDocument({
        ...doc,
        project: {
          ...doc.project,
          scene: { ...doc.project.scene, panoramaUrl: 'https://example.com' },
        },
      }),
    ).toBeNull()
    const withPosition = (position: unknown) => ({
      ...doc,
      project: {
        ...doc.project,
        objects: [{ ...doc.project.objects[0], position }],
      },
    })
    expect(readDirectorDocument(withPosition([0, 0, 0]))).not.toBeNull()
    expect(readDirectorDocument(withPosition([0, 0]))).toBeNull()
    expect(readDirectorDocument(withPosition([0, 0, 0, 0]))).toBeNull()
    expect(readDirectorDocument(withPosition([0, '0', 0]))).toBeNull()
    expect(
      readDirectorDocument({
        ...doc,
        project: { ...doc.project, objects: [{ ...doc.project.objects[0], position: [0, 0] }] },
      }),
    ).toBeNull()
  })
  it('saves and restores the complete single director node and uses one atomic export edit', () => {
    const editor = createCanvasEditor()
    editor.commands.add('director', { x: 0, y: 0 })
    const id = editor.read().nodes[0].id
    const doc = readDirectorDocument(fixture)!
    editor.commands.setDirector(id, doc)
    const before = editor.snapshot()
    const restored = createCanvasEditor()
    restored.commands.load(before)
    expect(restored.read().nodes[0].data.director).toEqual(doc)
    const assetId = crypto.randomUUID(),
      resultId = crypto.randomUUID(),
      next = { ...doc, updatedAt: new Date().toISOString(), preview: { assetId } }
    editor.commands.insertDirectorExport(
      id,
      doc.updatedAt,
      {
        id: resultId,
        type: 'image',
        schemaVersion: 1,
        name: '截图',
        position: { x: 600, y: 0 },
        data: { text: '', prompt: '' },
      },
      next,
    )
    const diff = canvasDiff(
      before,
      editor.snapshot(),
      { sessionId: crypto.randomUUID(), generation: 1 },
      1,
    )!
    expect(diff.nodes.create).toHaveLength(1)
    expect(diff.nodes.update).toHaveLength(1)
    expect(diff.edges.create[0]).toMatchObject({
      source: id,
      target: resultId,
      sourcePort: 'director',
      targetPort: 'source-media',
    })
    editor.commands.undo()
    expect(editor.read().nodes).toHaveLength(1)
    expect(editor.read().nodes[0].data.director).toEqual(doc)
    editor.commands.setWritable(false)
    expect(() =>
      editor.commands.insertDirectorExport(
        id,
        doc.updatedAt,
        { ...editor.read().nodes[0], id: resultId },
        next,
      ),
    ).toThrow('导演台版本或编辑资格已改变')
    expect(nodePolicies.get('director').clipboard({ director: fixture }, [])).toBeTruthy()
  })
  it('accepts one panorama and exposes only image and video outputs with source-media edges', () => {
    const editor = createCanvasEditor()
    editor.commands.add('director', { x: 0, y: 0 })
    editor.commands.add('image', { x: 500, y: 0 })
    editor.commands.add('image', { x: 1000, y: 0 })
    const [director, first, second] = editor.read().nodes
    expect(canConnect(editor.read(), first.id, director.id)).toBe(true)
    expect(canConnect(editor.read(), director.id, first.id)).toBe(true)
    expect(editor.snapshot().nodes[0].size).toEqual({ width: 420, height: 280 })
    editor.commands.connect(first.id, director.id)
    expect(editor.snapshot().edges[0].targetPort).toBe('panorama')
    expect(canConnect(editor.read(), second.id, director.id)).toBe(false)
    expect(canConnect(editor.read(), director.id, first.id)).toBe(false)
    editor.commands.connect(director.id, second.id)
    const video = editor.commands.add('video', { x: 1600, y: 0 }, director.id)
    expect(editor.snapshot().edges.slice(1)).toMatchObject(
      [second.id, video].map((target) => ({
        source: director.id,
        target,
        sourcePort: 'director',
        targetPort: 'source-media',
      })),
    )
    const audio = editor.commands.add('audio', { x: 2500, y: 0 })!
    expect(canConnect(editor.read(), director.id, audio)).toBe(false)
    const timeline = editor.commands.add(
      'video',
      { x: 3100, y: 0 },
      undefined,
      undefined,
      undefined,
      false,
      'timeline',
    )!
    expect(canConnect(editor.read(), director.id, timeline)).toBe(false)
  })
})
