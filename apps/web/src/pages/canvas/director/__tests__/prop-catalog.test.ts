import { describe, it, expect } from 'vitest'
import { createCanvasEditor } from '../../editor/editor'
import { nodePolicies } from '../../editor/nodes/builtins'
import { useDirectorDeskSessionStore as session } from '../store/director-session'
import {
  runtimeDirectorProject,
  storedDirectorProject,
  readDirectorDocument,
} from '../scene/document'
import { directorPropModels, getDirectorPropModel } from '../model-library/prop-models'
import { directorSelectableCharacterModels } from '../model-library/character-models'
import schemas from '@/constants/director-schema.json'

describe('local director model library', () => {
  it('only resolves shipped catalog IDs and all three bundled character rigs', () => {
    const models = directorPropModels.filter((m) => m.glbUrl)
    expect(models).toHaveLength(148)
    expect(new Set(models.map((m) => m.category)).size).toBe(15)
    expect([...schemas.DirectorPropModelId.enum].sort()).toEqual(
      directorPropModels.map((m) => m.id).sort(),
    )
    for (const model of models) {
      expect(model.glbUrl).toBe('/director-assets/props/' + model.id + '.glb')
      expect(model.thumbnailUrl).toBe('/director-assets/props/' + model.id + '.png')
      expect(model.color).toBe('#ffffff')
    }
    expect(directorSelectableCharacterModels.map((m) => m.rig)).toEqual(['ue4', 'mixamo', 'robot'])
    expect(
      directorSelectableCharacterModels.every((m) => m.url?.startsWith('/director-assets/')),
    ).toBe(true)
  })
  it('keeps model IDs, names and materials through save, restore and clipboard', () => {
    const editor = createCanvasEditor()
    const id = editor.commands.add('director', { x: 0, y: 0 })!
    const initial = editor.read().nodes[0].data.director!
    expect(initial.project).toMatchObject({ aspectRatio: '16:9', timelineDuration: 6 })
    expect(initial.project.objects[0]).toMatchObject({
      position: [0, 1.35, 4.1],
      lookAtPosition: [0, 1, 0],
    })
    session.getState().open(id, runtimeDirectorProject(initial))
    try {
      session.getState().updateScene({ cameraRigsVisible: true, flatBackground: true })
      const library = getDirectorPropModel('music/7670925368076')
      const prop = session.getState().addProp(library.id)
      const shape = session.getState().addProp('capsule')
      session.getState().addCharacter('xbot')
      session.getState().updateObject(prop!, { color: '#ff0000' })
      const doc = { ...initial, project: storedDirectorProject(session.getState().project!) }
      expect(doc.project.objects.find((o) => o.id === prop)).toMatchObject({
        propModelId: library.id,
        name: '木吉他1',
        color: '#ff0000',
      })
      expect(doc.project.objects.find((o) => o.id === shape)).toMatchObject({
        propModelId: 'capsule',
        propModelVersion: 2,
      })
      expect(readDirectorDocument(doc)).toEqual(doc)
      editor.commands.setDirector(id, doc)
      const snapshot = editor.snapshot()
      expect(JSON.stringify(snapshot)).not.toContain('.glb')
      editor.commands.load(snapshot)
      const data = editor.read().nodes[0].data
      expect(data.director?.project).toEqual(doc.project)
      expect(nodePolicies.get('director').clipboard(data, [])?.director?.project).toEqual(
        doc.project,
      )
      expect(
        readDirectorDocument({
          ...doc,
          project: {
            ...doc.project,
            objects: doc.project.objects.map((o) =>
              o.id === prop ? { ...o, propModelId: '../private' } : o,
            ),
          },
        }),
      ).toBeNull()
    } finally {
      session.getState().close()
    }
  })
})
