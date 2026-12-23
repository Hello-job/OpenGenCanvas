import { describe, expect, it } from 'vitest'
import { Schema } from '@tiptap/pm/model'
import { EditorState } from '@tiptap/pm/state'
import { history, undo, redo } from '@tiptap/pm/history'
import {
  agentContent,
  agentImages,
  readAgentContent,
  renderAgentPrompt,
} from '@/pages/agent/utils/composer'
import {
  removeAgentReference,
  reorderAgentReferences,
  referenceOrderPlugin,
} from '@/pages/agent/components/composer/reference-transactions'

const schema = new Schema({
  nodes: {
    doc: { content: 'paragraph+', attrs: { imageOrder: { default: [] } } },
    paragraph: { content: 'inline*' },
    text: { group: 'inline' },
    agentSkill: {
      inline: true,
      group: 'inline',
      atom: true,
      attrs: { id: {}, revision: {}, label: {} },
    },
    agentImage: {
      inline: true,
      group: 'inline',
      atom: true,
      attrs: { id: {}, nodeId: { default: null }, label: { default: null } },
    },
  },
})
const a = 'aaaaaaaa-0000-4000-8000-000000000001'
const b = 'aaaaaaaa-0000-4000-8000-000000000002'
function fixture() {
  let state = EditorState.create({
    schema,
    plugins: [history(), referenceOrderPlugin()],
    doc: schema.nodeFromJSON(
      agentContent([
        { type: 'text', text: '参考 ' },
        { type: 'image', assetId: a },
        { type: 'text', text: ' 与 ' },
        { type: 'image', assetId: b },
        { type: 'image', assetId: a },
      ]),
    ),
  })
  const dispatch = (tr: typeof state.tr) => {
    state = state.applyTransaction(tr).state
  }
  const parts = () => readAgentContent(state.doc.toJSON()).parts
  const input = () => ({
    text: renderAgentPrompt(parts(), state.doc.attrs.imageOrder),
    ids: agentImages(parts(), state.doc.attrs.imageOrder).map((image) => image.assetId),
  })
  return { state: () => state, dispatch, input }
}
describe('Agent reference history', () => {
  it('removes a skill without losing text or images and restores it through undo/redo', () => {
    const skill = { id: 'video-prompting', name: '提示词助手', revision: 'revision' }
    const parts = [
      { type: 'text' as const, text: '保留输入' },
      { type: 'image' as const, assetId: a },
    ]
    let state = EditorState.create({
      schema,
      plugins: [history(), referenceOrderPlugin()],
      doc: schema.nodeFromJSON(agentContent(parts, skill)),
    })
    const dispatch = (tr: typeof state.tr) => {
      state = state.applyTransaction(tr).state
    }
    dispatch(removeAgentReference(state.tr, 'agentSkill', skill.id))
    expect(readAgentContent(state.doc.toJSON())).toEqual({ parts, skillIds: [] })
    undo(state, dispatch)
    expect(readAgentContent(state.doc.toJSON())).toEqual({ parts, skillIds: [skill.id] })
    redo(state, dispatch)
    expect(readAgentContent(state.doc.toJSON())).toEqual({ parts, skillIds: [] })
  })
  it('undoes and redoes sorting without changing sentence positions or repeated references', () => {
    const f = fixture()
    f.dispatch(reorderAgentReferences(f.state().tr, [b, a]))
    expect(f.input()).toEqual({ text: '参考 [image 2] 与 [image 1][image 2]', ids: [b, a] })
    undo(f.state(), f.dispatch)
    expect(f.input()).toEqual({ text: '参考 [image 1] 与 [image 2][image 1]', ids: [a, b] })
    redo(f.state(), f.dispatch)
    expect(f.input().ids).toEqual([b, a])
  })
  it('restores the original order when undoing removal of the first image and its repeats', () => {
    const f = fixture()
    f.dispatch(removeAgentReference(f.state().tr, 'agentImage', a))
    expect(f.input()).toEqual({ text: '参考  与 [image 1]', ids: [b] })
    undo(f.state(), f.dispatch)
    expect(f.input()).toEqual({ text: '参考 [image 1] 与 [image 2][image 1]', ids: [a, b] })
    redo(f.state(), f.dispatch)
    expect(f.input().ids).toEqual([b])
  })
  it('keeps deletion and order normalization in one history event for keyboard edits', () => {
    const f = fixture()
    f.dispatch(reorderAgentReferences(f.state().tr, [b, a]))
    let position = 0
    f.state().doc.descendants((node, at) => {
      if (node.attrs.id === b) position = at
    })
    f.dispatch(f.state().tr.delete(position, position + 1))
    expect(f.input().ids).toEqual([a])
    undo(f.state(), f.dispatch)
    expect(f.input()).toEqual({ text: '参考 [image 2] 与 [image 1][image 2]', ids: [b, a] })
  })
  it('ignores incomplete and repeated resource orders', () => {
    const f = fixture()
    expect(reorderAgentReferences(f.state().tr, [a]).docChanged).toBe(false)
    expect(reorderAgentReferences(f.state().tr, [a, a]).docChanged).toBe(false)
  })
})
