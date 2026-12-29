import { describe, expect, it } from 'vitest'
import {
  createScriptDocument,
  createScriptShot,
  readScriptDocument,
} from '@/pages/canvas/editor/script/document'
import {
  previewScriptAssetRename,
  renameScriptAsset,
  deleteScriptAsset,
  scriptAssetEditFingerprint,
  scriptAssetReferencingShots,
} from '@/pages/canvas/editor/script/asset-edits'
import {
  bindScriptImage,
  resetScriptCharacterImage,
  readScriptImageDrag,
  scriptImageFingerprint,
  scriptImageMedia,
} from '@/pages/canvas/editor/script/image-binding'
import type { ImageAsset } from '@opengencanvas/client/types/image-generation'
import type { CanvasNode } from '@/pages/canvas/editor/document'

function fixture() {
  const doc = createScriptDocument(),
    roleId = crypto.randomUUID(),
    propId = crypto.randomUUID()
  doc.assets = [
    { id: roleId, kind: 'character', name: '旅人', description: '旅人的旧外套' },
    { id: propId, kind: 'prop', name: '行李', description: '黑色行李箱' },
  ]
  Object.assign(doc.shots[0], {
    description: '@旅人带着行李走进车站',
    emotion: '旅人疲惫',
    dialogue: '旅人说：终于到了',
    dialogueLines: [
      { id: crypto.randomUUID(), kind: 'speech', characterRef: roleId, text: '旅人终于到了' },
    ],
    bgm: '旅人主题曲',
    sfx: '旅人的脚步',
    assetIds: [roleId, propId],
    imagePrompt: '@旅人画面',
    videoPrompt: `@${roleId}缓慢走入`,
    imagePromptState: 'synced',
    videoPromptState: 'synced',
    composed: true,
  })
  doc.shots.push({
    ...createScriptShot(),
    description: '车站外景',
    imagePrompt: '车站',
    videoPrompt: '定镜车站',
    imagePromptState: 'synced',
    videoPromptState: 'synced',
    composed: true,
  })
  return { doc, roleId, propId }
}

describe('script asset references', () => {
  it('previews every changed shot field without changing the document, and marks only affected prompts stale', () => {
    const { doc, roleId } = fixture(),
      before = structuredClone(doc),
      preview = previewScriptAssetRename(doc, roleId, '  游客  ')
    expect(doc).toEqual(before)
    expect(preview.changes.map((c) => c.field)).toEqual(
      expect.arrayContaining([
        '画面',
        '情绪',
        '对白',
        '背景音乐',
        '音效细节',
        '图片提示词',
        '对白 1',
      ]),
    )
    const next = renameScriptAsset(doc, preview)
    expect(next.assets[0].name).toBe('游客')
    expect(next.shots[0].description).toContain('@游客')
    expect(next.shots[0].dialogueLines![0]).toMatchObject({
      characterRef: roleId,
      text: '游客终于到了',
    })
    expect(next.shots[0].imagePromptState).toBe('stale')
    expect(next.shots[1]).toEqual(doc.shots[1])
    expect(readScriptDocument(next)).not.toBeNull()
  })
  it('refuses a confirmed replacement if the reviewed document changed meanwhile', () => {
    const { doc, roleId } = fixture(),
      preview = previewScriptAssetRename(doc, roleId, '游客')
    const changed = {
      ...doc,
      shots: doc.shots.map((s, i) => (i ? { ...s, description: '新的车站外景' } : s)),
    }
    expect(() => renameScriptAsset(changed, preview)).toThrow('重新核对')
    expect(doc.assets[0].name).toBe('旅人')
    expect(() => previewScriptAssetRename(doc, roleId, ' ')).toThrow('不能为空')
  })
  it('keeps plain words and the speaker identity as text, without saving dangling entity IDs', () => {
    const { doc, roleId } = fixture(),
      next = deleteScriptAsset(doc, roleId, 'keep_text', scriptAssetEditFingerprint(doc))
    expect(next.shots[0].description).toBe('旅人带着行李走进车站')
    expect(next.shots[0].videoPrompt).toBe('旅人缓慢走入')
    expect(next.shots[0].dialogueLines![0]).toMatchObject({
      text: '旅人：旅人终于到了',
      characterRef: undefined,
    })
    expect(next.shots[0].assetIds).not.toContain(roleId)
    expect(next.assets.some((a) => a.id === roleId)).toBe(false)
    expect(next.shots[0].imagePromptState).toBe('stale')
    expect(readScriptDocument(next)).not.toBeNull()
  })
  it('clears explicit character references while retaining spoken words; props only permit keep_text', () => {
    const { doc, roleId, propId } = fixture(),
      next = deleteScriptAsset(doc, roleId, 'clear_refs', scriptAssetEditFingerprint(doc))
    expect(next.shots[0].description).toBe('带着行李走进车站')
    expect(next.shots[0].dialogueLines![0]).toMatchObject({
      text: '旅人终于到了',
      characterRef: undefined,
    })
    expect(next.shots[0].dialogue).toBe('旅人说：终于到了')
    expect(scriptAssetReferencingShots(doc, roleId)).toHaveLength(1)
    expect(() =>
      deleteScriptAsset(doc, propId, 'clear_refs', scriptAssetEditFingerprint(doc)),
    ).toThrow('道具')
    expect(() =>
      deleteScriptAsset(
        { ...doc, style: '新版' },
        roleId,
        'keep_text',
        scriptAssetEditFingerprint(doc),
      ),
    ).toThrow('重新核对')
  })
})

it('removes historical per-shot override keys even when the role is no longer in assetIds', () => {
  const { doc, roleId } = fixture()
  doc.shots[1].characterDescriptions = { [roleId]: '' }
  doc.shots[1].characterImages = { [roleId]: null }
  const next = deleteScriptAsset(doc, roleId, 'keep_text', scriptAssetEditFingerprint(doc))
  expect(Object.hasOwn(next.shots[1].characterDescriptions ?? {}, roleId)).toBe(false)
  expect(Object.hasOwn(next.shots[1].characterImages ?? {}, roleId)).toBe(false)
  expect(readScriptDocument(next)).not.toBeNull()
})

describe('script image binding', () => {
  const image: ImageAsset = {
    id: crypto.randomUUID(),
    contentType: 'image/png',
    width: 32,
    height: 32,
    byteSize: 20,
    url: '/api/v1/image-assets/authorized',
    createdAt: '2026-11-01T00:00:00Z',
  }
  const imageNode: CanvasNode = {
    id: crypto.randomUUID(),
    type: 'image',
    schemaVersion: 1,
    name: '参考图',
    position: { x: 0, y: 0 },
    data: { text: '', prompt: '', result: image },
  }
  it('copies an authorized image between role and reference-frame bindings and serializes no URL', () => {
    const { doc, roleId } = fixture(),
      roleBound = bindScriptImage(doc, { assetId: roleId }, image, [imageNode]),
      frameBound = bindScriptImage(roleBound, { shotId: doc.shots[0].id }, image, [imageNode])
    expect(frameBound.shots[0].referenceFrame).toEqual({
      assetId: image.id,
      imageNodeId: imageNode.id,
    })
    expect(frameBound.assets[0].assetId).toBe(image.id)
    expect(JSON.stringify(frameBound)).not.toContain(image.url)
    expect(scriptImageMedia(frameBound, { shotId: doc.shots[0].id }, [imageNode])?.id).toBe(
      image.id,
    )
    expect(readScriptDocument(frameBound)).not.toBeNull()
    const cleared = bindScriptImage(frameBound, { shotId: doc.shots[0].id }, undefined, [imageNode])
    expect(cleared.shots[0].referenceFrame).toBeUndefined()
    expect(cleared.assets[0].assetId).toBe(image.id)
  })
  it('refuses stale upload binding and accepts only well-formed drag target identities', () => {
    const { doc, roleId } = fixture(),
      expected = scriptImageFingerprint(doc, { assetId: roleId }),
      changed = bindScriptImage(doc, { assetId: roleId }, image, [imageNode])
    expect(() => bindScriptImage(changed, { assetId: roleId }, undefined, [], expected)).toThrow(
      '未覆盖新绑定',
    )
    expect(
      readScriptImageDrag(
        JSON.stringify({
          nodeId: imageNode.id,
          assetId: roleId,
          mediaId: image.id,
          url: 'https://untrusted.test',
        }),
      ),
    ).toEqual({ nodeId: imageNode.id, assetId: roleId, shotId: undefined, mediaId: image.id })
    expect(readScriptImageDrag('{')).toBeNull()
    expect(
      readScriptImageDrag(
        JSON.stringify({
          nodeId: imageNode.id,
          assetId: roleId,
          shotId: doc.shots[0].id,
          mediaId: image.id,
        }),
      ),
    ).toMatchObject({ assetId: roleId, shotId: doc.shots[0].id })
  })
  it('pins each shot character image, permits explicit empty and restores shared without changing other shots', () => {
    const { doc, roleId } = fixture()
    const target = { shotId: doc.shots[0].id, assetId: roleId }
    const shared = bindScriptImage(doc, { assetId: roleId }, image, [imageNode])
    const otherImage = { ...image, id: crypto.randomUUID() }
    const override = bindScriptImage(shared, target, otherImage, [])
    expect(override.assets[0].assetId).toBe(image.id)
    expect(override.shots[0].characterImages![roleId]!.assetId).toBe(otherImage.id)
    expect(override.shots[1]).toEqual(shared.shots[1])
    expect(scriptImageMedia(override, target, [imageNode], [otherImage])?.id).toBe(otherImage.id)
    const cleared = bindScriptImage(override, target, undefined, [])
    expect(cleared.shots[0].characterImages![roleId]).toBeNull()
    expect(scriptImageMedia(cleared, target, [imageNode], [otherImage])).toBeUndefined()
    const inherited = resetScriptCharacterImage(cleared, target)
    expect(inherited.shots[0].characterImages).toBeUndefined()
    expect(scriptImageMedia(inherited, target, [imageNode])?.id).toBe(image.id)
    const stale = scriptImageFingerprint(cleared, target)
    expect(() => bindScriptImage(inherited, target, otherImage, [], stale)).toThrow('未覆盖新绑定')
    const frame = bindScriptImage(doc, { shotId: doc.shots[0].id }, image, [imageNode])
    expect(
      scriptImageMedia(
        frame,
        { shotId: doc.shots[0].id },
        [{ ...imageNode, data: { ...imageNode.data, result: otherImage } }],
        [image],
      )?.id,
    ).toBe(image.id)
  })
})
