import { describe, expect, it } from 'vitest'
import {
  createScriptDocument,
  readScriptDocument,
  changeScript,
  composeScript,
  scriptCSV,
  remapScript,
  scriptReferenceFrame,
  scriptDialogueText,
  scriptCharacterMedia,
} from '@/pages/canvas/editor/script/document'
import { parseScriptDraft, scriptDraftPrompt } from '@/pages/canvas/editor/script/ai'
import { filterScriptShots } from '@/pages/canvas/editor/script/table-view'
import { scriptStructuredPrompt } from '@/pages/canvas/editor/script/output-prompt'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import type { MediaAsset } from '@/types/media'

function fixture() {
  const doc = createScriptDocument()
  const character = {
    id: crypto.randomUUID(),
    kind: 'character' as const,
    name: '小猫',
    description: '短毛猫',
  }
  doc.assets = [character]
  const frame = { assetId: crypto.randomUUID(), imageNodeId: crypto.randomUUID() }
  doc.shots[0] = {
    ...doc.shots[0],
    description: '小猫穿过雨幕',
    emotion: '坚定',
    referenceFrame: frame,
    bgm: '低沉弦乐',
    sfx: '雨声',
    dialogue: '兼容旧对白',
    dialogueLines: [
      { id: crypto.randomUUID(), kind: 'speech', characterRef: character.id, text: '出发吧' },
      { id: crypto.randomUUID(), kind: 'voiceover', text: '旅途开始了' },
    ],
    assetIds: [character.id],
  }
  return { doc, character, frame }
}

describe('complete script shot fields', () => {
  it('round-trips the complete document without retaining URLs or untrusted line/frame fields', () => {
    const { doc } = fixture()
    const raw = structuredClone(doc)
    Object.assign(raw.shots[0].referenceFrame!, { url: 'https://foreign.invalid/private' })
    Object.assign(raw.shots[0].dialogueLines![0], { hidden: 'discard' })
    const read = readScriptDocument(raw)
    expect(read).toEqual(doc)
    expect(read!.shots[0].referenceFrame).not.toBe(raw.shots[0].referenceFrame)
    expect(read!.shots[0].dialogueLines![0]).not.toBe(raw.shots[0].dialogueLines![0])
  })

  it('preserves native video provenance and rejects incomplete or reversed source times', () => {
    const { doc } = fixture()
    Object.assign(doc.shots[0], {
      sourceVideoNodeId: crypto.randomUUID(),
      sourceStart: 0,
      sourceEnd: 2.125,
    })
    expect(readScriptDocument(doc)).toEqual(doc)
    const csv = scriptCSV(doc)
    expect(csv).toContain('来源视频节点 ID')
    expect(csv).toContain('2.125')
    for (const patch of [
      { sourceEnd: undefined },
      { sourceVideoNodeId: undefined },
      { sourceStart: -1 },
      { sourceEnd: 0 },
      { sourceEnd: Number.NaN },
    ]) {
      const invalid = structuredClone(doc)
      Object.assign(invalid.shots[0], patch)
      expect(readScriptDocument(invalid)).toBeNull()
    }
  })

  it('rejects invalid frames, non-character speakers, duplicate line IDs and oversized optional text', () => {
    const { doc } = fixture()
    const mutate = (edit: (value: typeof doc) => void) => {
      const value = structuredClone(doc)
      edit(value)
      expect(readScriptDocument(value)).toBeNull()
    }
    mutate((value) => {
      value.shots[0].referenceFrame!.assetId = 'https://foreign.invalid/image'
    })
    mutate((value) => {
      value.assets[0].kind = 'prop'
    })
    mutate((value) => {
      value.shots[0].dialogueLines![1].id = value.shots[0].dialogueLines![0].id
    })
    mutate((value) => {
      value.shots[0].emotion = '很'.repeat(2001)
    })
  })

  it('invalidates only the edited shot while retaining old prompt content', () => {
    const { doc } = fixture()
    const composed = composeScript(doc, [], [], { allowMissingAssets: true })
    composed.shots.push({ ...structuredClone(composed.shots[0]), id: crypto.randomUUID() })
    for (const patch of [
      { emotion: '恐惧' },
      { bgm: '停止' },
      { sfx: '雷声' },
      { referenceFrame: undefined },
      { dialogueLines: [] },
    ]) {
      const next = changeScript(composed, {
        ...composed,
        shots: composed.shots.map((shot, index) => (index ? shot : { ...shot, ...patch })),
      })
      expect(next.shots[0].imagePromptState).toBe('stale')
      expect(next.shots[0].imagePrompt).toBe(composed.shots[0].imagePrompt)
      expect(next.shots[1].imagePromptState).toBe('synced')
    }
  })

  it('includes structured speakers, emotion and sound layers in both compose paths and export', () => {
    const { doc, character, frame } = fixture()
    const composed = composeScript(doc, [], [], { allowMissingAssets: true })
    const values = [
      composed.shots[0].imagePrompt,
      composed.shots[0].videoPrompt,
      scriptStructuredPrompt(doc, doc.shots[0], 'image', ''),
      scriptStructuredPrompt(doc, doc.shots[0], 'video', ''),
    ]
    for (const value of values) {
      expect(value).toContain('小猫：出发吧')
      expect(value).toContain('旁白：旅途开始了')
      expect(value).toContain('情绪：坚定')
      expect(value).toContain('背景音乐：低沉弦乐')
      expect(value).toContain('拟音：雨声')
      expect(value).not.toContain('兼容旧对白')
    }
    const csv = scriptCSV(doc)
    for (const value of [
      '角色1',
      '角色描述1',
      '角色图1素材 ID',
      '结构对白',
      '背景音乐',
      character.id,
      frame.assetId,
      '小猫：出发吧',
    ])
      expect(csv).toContain(value)
  })

  it('filters actual structured dialogue and complete fields rather than stale legacy projections', () => {
    const { doc, frame } = fixture()
    for (const [field, value] of [
      ['emotion', '坚定'],
      ['bgm', '弦乐'],
      ['sfx', '雨声'],
      ['referenceFrame', frame.assetId],
      ['dialogue', '旅途开始'],
    ] as const)
      expect(
        filterScriptShots(doc, {
          hiddenColumns: [],
          filters: [{ field, operator: 'contains', value }],
        }),
      ).toEqual(doc.shots)
    expect(
      filterScriptShots(doc, {
        hiddenColumns: [],
        filters: [{ field: 'dialogue', operator: 'contains', value: '兼容旧对白' }],
      }),
    ).toEqual([])
  })

  it('pins reference frames to media identity across source reruns and remaps only copied node links', () => {
    const { doc, frame } = fixture()
    const media: MediaAsset = {
      id: frame.assetId,
      url: '/owned/frame',
      contentType: 'image/png',
      width: 1,
      height: 1,
      byteSize: 1,
      createdAt: '2026-11-02T00:00:00Z',
    }
    const node: CanvasNode = {
      id: frame.imageNodeId,
      type: 'image',
      name: '图',
      schemaVersion: 1,
      position: { x: 0, y: 0 },
      data: {
        text: '',
        prompt: '',
        result: { ...media, id: crypto.randomUUID(), url: '/owned/new' },
      },
    }
    expect(scriptReferenceFrame(doc.shots[0], [node])).toBeUndefined()
    expect(scriptReferenceFrame(doc.shots[0], [node], [media])).toBe(media)
    const copied = crypto.randomUUID()
    expect(
      remapScript({ script: doc }, new Map([[frame.imageNodeId, copied]])).script.shots[0]
        .referenceFrame,
    ).toEqual({ assetId: frame.assetId, imageNodeId: copied })
    expect(remapScript({ script: doc }, new Map()).script.shots[0].referenceFrame).toEqual({
      assetId: frame.assetId,
    })
  })

  it('keeps per-shot character descriptions separate from shared definitions', () => {
    const { doc, character } = fixture()
    doc.shots[0].characterDescriptions = { [character.id]: '本镜头湿透的短毛猫' }
    expect(readScriptDocument(doc)?.shots[0].characterDescriptions).toEqual(
      doc.shots[0].characterDescriptions,
    )
    expect(composeScript(doc, [], [], { allowMissingAssets: true }).shots[0].imagePrompt).toContain(
      '本镜头湿透的短毛猫',
    )
    expect(scriptStructuredPrompt(doc, doc.shots[0], 'image', '')).toContain('本镜头湿透的短毛猫')
    expect(scriptCSV(doc)).toContain('本镜头湿透的短毛猫')
    expect(doc.assets[0].description).toBe('短毛猫')
    doc.shots[0].characterDescriptions = { [crypto.randomUUID()]: '未知角色' }
    expect(readScriptDocument(doc)).toBeNull()
  })

  it('marks prompts stale for referenced assets outside the explicit asset list', () => {
    const { doc, character } = fixture()
    doc.shots[0].assetIds = []
    doc.shots[0].dialogueLines = []
    doc.shots[0].description = '@小猫穿过雨幕'
    const composed = composeScript(doc, [], [], { allowMissingAssets: true })
    const next = changeScript(composed, {
      ...composed,
      assets: [{ ...character, assetId: crypto.randomUUID() }],
    })
    expect(next.shots[0].imagePromptState).toBe('stale')
    expect(next.shots[0].videoPromptState).toBe('stale')
  })

  it('pins per-shot character images and treats null as explicit no-image rather than shared fallback', () => {
    const { doc, character, frame } = fixture()
    const shared: MediaAsset = {
      id: crypto.randomUUID(),
      url: '/owned/shared',
      contentType: 'image/png',
      width: 1,
      height: 1,
      byteSize: 1,
      createdAt: '2026-11-02T00:00:00Z',
    }
    const override = { ...shared, id: frame.assetId, url: '/owned/override' }
    Object.assign(character, { assetId: shared.id })
    doc.shots[0].characterImages = {
      [character.id]: { assetId: override.id, imageNodeId: frame.imageNodeId },
    }
    expect(readScriptDocument(doc)?.shots[0].characterImages).toEqual(doc.shots[0].characterImages)
    expect(scriptCharacterMedia(doc.shots[0], character, [], [shared, override])).toBe(override)
    expect(composeScript(doc, [], [shared, override]).shots[0].composed).toBe(true)
    expect(scriptCSV(doc)).toContain(override.id)
    expect(remapScript({ script: doc }, new Map()).script.shots[0].characterImages).toEqual({
      [character.id]: { assetId: override.id },
    })
    doc.shots[0].characterImages[character.id] = null
    expect(scriptCharacterMedia(doc.shots[0], character, [], [shared, override])).toBeUndefined()
    expect(() => composeScript(doc, [], [shared, override])).toThrow('参考资产尚未就绪')
    expect(readScriptDocument(doc)?.shots[0].characterImages).toEqual({ [character.id]: null })
  })

  it('never treats owned video metadata as a reference frame or character picture', () => {
    const { doc, character, frame } = fixture()
    const video: MediaAsset = {
      id: frame.assetId,
      url: '/owned/video',
      contentType: 'video/mp4',
      width: 1,
      height: 1,
      byteSize: 1,
      createdAt: '2026-11-02T00:00:00Z',
    }
    expect(scriptReferenceFrame(doc.shots[0], [], [video])).toBeUndefined()
    Object.assign(character, { assetId: video.id })
    expect(scriptCharacterMedia(doc.shots[0], character, [], [video])).toBeUndefined()
    doc.shots[0].characterImages = { [character.id]: { assetId: video.id } }
    expect(scriptCharacterMedia(doc.shots[0], character, [], [video])).toBeUndefined()
  })

  it('parses full AI speaker keys into owned document IDs and includes full context for recomposition', () => {
    const { doc } = fixture()
    const raw = {
      assets: [{ key: 'cat', kind: 'character', name: '小猫', description: '短毛猫' }],
      shots: [
        {
          duration: 5,
          description: '雨中小猫',
          shotSize: '近景',
          lighting: '夜景',
          dialogue: '',
          sound: '',
          camera: '推进',
          emotion: '坚定',
          bgm: '弦乐',
          sfx: '雨声',
          assetKeys: ['cat'],
          dialogueLines: [{ kind: 'speech', text: '走吧', characterKey: 'cat' }],
        },
      ],
    }
    const parsed = parseScriptDraft(JSON.stringify(raw), doc)
    expect(parsed.shots[0].dialogueLines![0].characterRef).toBe(parsed.assets[0].id)
    expect(scriptDialogueText(parsed.shots[0], parsed.assets)).toBe('小猫：走吧')
    const context = scriptDraftPrompt(parsed, 'prompts', [parsed.shots[0].id])
    for (const value of ['dialogueLines', 'emotion', 'bgm', 'sfx']) expect(context).toContain(value)
    raw.shots[0].dialogueLines[0].characterKey = 'foreign'
    expect(() => parseScriptDraft(JSON.stringify(raw), doc)).toThrow('AI 对白角色无效')
  })
})
