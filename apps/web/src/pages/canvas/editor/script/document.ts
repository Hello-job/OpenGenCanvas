import { scriptTrackAssetIds } from './prompt'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import type { ScriptDocument, ScriptShot, ScriptAsset } from '@/types/script'
import type { MediaAsset } from '@/types/media'

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const text = (value: unknown, max: number): value is string =>
  typeof value === 'string' && [...value].length <= max && !value.includes('\0')
const id = (value: unknown): value is string => typeof value === 'string' && uuid.test(value)

export function createScriptShot(): ScriptShot {
  return {
    id: crypto.randomUUID(),
    duration: 5,
    description: '',
    shotSize: '',
    lighting: '',
    dialogue: '',
    sound: '',
    camera: '',
    assetIds: [],
    imagePrompt: '',
    videoPrompt: '',
    composed: false,
  }
}
export function createScriptDocument(): ScriptDocument {
  return {
    schemaVersion: 1,
    revision: 1,
    brief: '',
    style: '',
    shots: [createScriptShot()],
    assets: [],
  }
}

// Clipboard/import data is untrusted. Keep runtime URLs and foreign fields out of saved data.
export function readScriptDocument(value: unknown): ScriptDocument | null {
  if (!value || typeof value !== 'object') return null
  const d = value as ScriptDocument
  if (
    d.schemaVersion !== 1 ||
    !Number.isSafeInteger(d.revision) ||
    d.revision < 1 ||
    !text(d.brief, 8000) ||
    !text(d.style, 2000) ||
    !Array.isArray(d.shots) ||
    d.shots.length < 1 ||
    d.shots.length > 100 ||
    !Array.isArray(d.assets) ||
    d.assets.length > 100
  )
    return null
  const assets = new Set<string>(),
    shots = new Set<string>()
  for (const a of d.assets) {
    if (
      !a ||
      !id(a.id) ||
      assets.has(a.id) ||
      !['character', 'scene', 'prop'].includes(a.kind) ||
      !text(a.name, 200) ||
      !a.name.trim() ||
      !text(a.description, 4000) ||
      (a.assetId !== undefined && !id(a.assetId)) ||
      (a.imageNodeId !== undefined && !id(a.imageNodeId))
    )
      return null
    assets.add(a.id)
  }
  for (const s of d.shots) {
    if (
      !s ||
      !id(s.id) ||
      shots.has(s.id) ||
      ((s.sourceStart !== undefined ||
        s.sourceEnd !== undefined ||
        s.sourceVideoNodeId !== undefined) &&
        (!id(s.sourceVideoNodeId) ||
          !Number.isFinite(s.sourceStart) ||
          !Number.isFinite(s.sourceEnd) ||
          s.sourceStart! < 0 ||
          s.sourceEnd! <= s.sourceStart! ||
          s.sourceEnd! > 36000)) ||
      !Number.isFinite(s.duration) ||
      s.duration < 1 ||
      s.duration > 60 ||
      !text(s.description, 4000) ||
      !text(s.shotSize, 100) ||
      ['emotion', 'bgm', 'sfx'].some((key) => {
        const value = s[key as 'emotion']
        return value !== undefined && !text(value, 2000)
      }) ||
      (s.characterImages !== undefined &&
        (!s.characterImages ||
          typeof s.characterImages !== 'object' ||
          Array.isArray(s.characterImages) ||
          Object.entries(s.characterImages).length > 20 ||
          Object.entries(s.characterImages).some(
            ([key, ref]) =>
              !d.assets.some((asset) => asset.id === key && asset.kind === 'character') ||
              (ref !== null &&
                (!ref ||
                  typeof ref !== 'object' ||
                  !id(ref.assetId) ||
                  (ref.imageNodeId !== undefined && !id(ref.imageNodeId)))),
          ))) ||
      (s.characterDescriptions !== undefined &&
        (!s.characterDescriptions ||
          typeof s.characterDescriptions !== 'object' ||
          Array.isArray(s.characterDescriptions) ||
          Object.entries(s.characterDescriptions).length > 20 ||
          Object.entries(s.characterDescriptions).some(
            ([key, value]) =>
              !d.assets.some((asset) => asset.id === key && asset.kind === 'character') ||
              !text(value, 4000),
          ))) ||
      (s.referenceFrame !== undefined &&
        (!s.referenceFrame ||
          !id(s.referenceFrame.assetId) ||
          (s.referenceFrame.imageNodeId !== undefined && !id(s.referenceFrame.imageNodeId)))) ||
      (s.dialogueLines !== undefined &&
        (!Array.isArray(s.dialogueLines) ||
          s.dialogueLines.length > 50 ||
          new Set(s.dialogueLines.map((line) => line?.id)).size !== s.dialogueLines.length ||
          s.dialogueLines.some(
            (line) =>
              !line ||
              !id(line.id) ||
              !['speech', 'voiceover'].includes(line.kind) ||
              !text(line.text, 2000) ||
              (line.characterRef !== undefined &&
                !d.assets.some((a) => a.id === line.characterRef && a.kind === 'character')),
          ))) ||
      !['lighting', 'dialogue', 'sound', 'camera'].every((k) => text(s[k as 'lighting'], 2000)) ||
      !text(s.imagePrompt, 8000) ||
      !text(s.videoPrompt, 8000) ||
      typeof s.composed !== 'boolean' ||
      [s.imagePromptState, s.videoPromptState].some(
        (value) =>
          value !== undefined && !['none', 'synced', 'stale', 'generating'].includes(value),
      ) ||
      (s.composed && (!s.imagePrompt.trim() || !s.videoPrompt.trim())) ||
      !Array.isArray(s.assetIds) ||
      s.assetIds.length > 20 ||
      new Set(s.assetIds).size !== s.assetIds.length ||
      s.assetIds.some((a) => !assets.has(a))
    )
      return null
    shots.add(s.id)
  }
  if (
    d.draft &&
    (!id(d.draft.requestId) ||
      !id(d.draft.modelId) ||
      !text(d.draft.modelRevision, 100) ||
      !d.draft.modelRevision ||
      !text(d.draft.text, 32768) ||
      !d.draft.text.trim() ||
      new TextEncoder().encode(d.draft.text).length > 32768 ||
      !Number.isSafeInteger(d.draft.baseRevision) ||
      d.draft.baseRevision < 1 ||
      d.draft.baseRevision > d.revision)
  )
    return null
  if (d.draft) {
    if (
      d.draft.videoUnderstanding !== undefined &&
      !['native', 'frames'].includes(d.draft.videoUnderstanding)
    )
      return null
    if (d.draft.protocolVersion !== undefined && d.draft.protocolVersion !== 2) return null
    const mode = d.draft.mode ?? 'full',
      targets = d.draft.shotIds
    if (!['full', 'assets', 'prompts'].includes(mode)) return null
    if (mode === 'prompts') {
      if (
        !Array.isArray(targets) ||
        !targets.length ||
        targets.length > 20 ||
        new Set(targets).size !== targets.length ||
        targets.some((id) => !shots.has(id))
      )
        return null
    } else if (targets !== undefined) return null
  }
  const result: ScriptDocument = {
    schemaVersion: 1,
    revision: d.revision,
    brief: d.brief,
    style: d.style,
    assets: d.assets.map((a) => ({
      id: a.id,
      kind: a.kind,
      name: a.name,
      description: a.description,
      ...(a.assetId ? { assetId: a.assetId } : {}),
      ...(a.imageNodeId ? { imageNodeId: a.imageNodeId } : {}),
    })),
    shots: d.shots.map((s) => ({
      id: s.id,
      duration: s.duration,
      description: s.description,
      shotSize: s.shotSize,
      lighting: s.lighting,
      dialogue: s.dialogue,
      sound: s.sound,
      camera: s.camera,
      ...(s.characterImages
        ? {
            characterImages: Object.fromEntries(
              Object.entries(s.characterImages).map(([key, ref]) => [
                key,
                ref
                  ? {
                      assetId: ref.assetId,
                      ...(ref.imageNodeId ? { imageNodeId: ref.imageNodeId } : {}),
                    }
                  : null,
              ]),
            ),
          }
        : {}),
      ...(s.characterDescriptions ? { characterDescriptions: { ...s.characterDescriptions } } : {}),
      ...(s.sourceStart !== undefined
        ? {
            sourceVideoNodeId: s.sourceVideoNodeId,
            sourceStart: s.sourceStart,
            sourceEnd: s.sourceEnd,
          }
        : {}),
      ...(s.emotion !== undefined ? { emotion: s.emotion } : {}),
      ...(s.bgm !== undefined ? { bgm: s.bgm } : {}),
      ...(s.sfx !== undefined ? { sfx: s.sfx } : {}),
      ...(s.referenceFrame
        ? {
            referenceFrame: {
              assetId: s.referenceFrame.assetId,
              ...(s.referenceFrame.imageNodeId
                ? { imageNodeId: s.referenceFrame.imageNodeId }
                : {}),
            },
          }
        : {}),
      ...(s.dialogueLines
        ? {
            dialogueLines: s.dialogueLines.map((line) => ({
              id: line.id,
              kind: line.kind,
              text: line.text,
              ...(line.characterRef ? { characterRef: line.characterRef } : {}),
            })),
          }
        : {}),
      assetIds: [...s.assetIds],
      imagePrompt: s.imagePrompt,
      videoPrompt: s.videoPrompt,
      composed: s.composed,
      ...(s.imagePromptState ? { imagePromptState: s.imagePromptState } : {}),
      ...(s.videoPromptState ? { videoPromptState: s.videoPromptState } : {}),
    })),
    ...(d.draft
      ? {
          draft: {
            ...(d.draft.protocolVersion ? { protocolVersion: d.draft.protocolVersion } : {}),
            requestId: d.draft.requestId,
            modelId: d.draft.modelId,
            modelRevision: d.draft.modelRevision,
            text: d.draft.text,
            baseRevision: d.draft.baseRevision,
            ...(d.draft.mode ? { mode: d.draft.mode } : {}),
            ...(d.draft.videoUnderstanding
              ? { videoUnderstanding: d.draft.videoUnderstanding }
              : {}),
            ...(d.draft.shotIds ? { shotIds: [...d.draft.shotIds] } : {}),
          },
        }
      : {}),
  }
  return new TextEncoder().encode(JSON.stringify(result)).length <= 120 * 1024 ? result : null
}

// Structured lines are authoritative when present; legacy prose remains readable.
export function scriptDialogueText(shot: ScriptShot, assets: ScriptAsset[]): string {
  if (!shot.dialogueLines?.length) return shot.dialogue
  return shot.dialogueLines
    .map((line) => {
      const speaker = assets.find((a) => a.id === line.characterRef && a.kind === 'character')?.name
      const label = line.kind === 'voiceover' ? (speaker ? `${speaker}旁白` : '旁白') : speaker
      return line.text.trim() ? `${label ? `${label}：` : ''}${line.text}` : ''
    })
    .filter(Boolean)
    .join('\n')
}

export function scriptCharacterDescription(shot: ScriptShot, asset: ScriptAsset) {
  const override = asset.kind === 'character' ? shot.characterDescriptions?.[asset.id] : undefined
  return override?.trim() ? override : asset.description
}

function scriptImageMedia(
  value: MediaAsset | undefined,
): value is Extract<MediaAsset, { contentType: 'image/png' | 'image/jpeg' | 'image/webp' }> {
  return !!value && ['image/png', 'image/jpeg', 'image/webp'].includes(value.contentType)
}

export function scriptReferenceFrame(
  shot: ScriptShot,
  nodes: CanvasNode[],
  media: MediaAsset[] = [],
) {
  const ref = shot.referenceFrame
  if (!ref) return undefined
  // A frame is a pinned media identity. A later rerun of its image node must not replace it.
  return (
    media.find((asset) => asset.id === ref.assetId && scriptImageMedia(asset)) ??
    nodes.find(
      (node) =>
        node.type === 'image' &&
        !node.data.layerComposition &&
        node.data.result?.id === ref.assetId &&
        scriptImageMedia(node.data.result),
    )?.data.result
  )
}

export function scriptCharacterMedia(
  shot: ScriptShot,
  asset: ScriptAsset,
  nodes: CanvasNode[],
  media: MediaAsset[] = [],
) {
  if (
    asset.kind === 'character' &&
    shot.characterImages &&
    Object.hasOwn(shot.characterImages, asset.id)
  ) {
    const override = shot.characterImages[asset.id]
    return override
      ? scriptReferenceFrame({ ...shot, referenceFrame: override }, nodes, media)
      : undefined
  }
  return scriptAssetMedia(asset, nodes, media)
}

export function scriptShotAssetIds(shot: ScriptShot) {
  return [
    ...new Set([
      ...shot.assetIds,
      ...(shot.dialogueLines ?? []).flatMap((line) =>
        line.characterRef ? [line.characterRef] : [],
      ),
    ]),
  ]
}

export function scriptPromptState(shot: ScriptShot, track: 'image' | 'video') {
  const text = track === 'image' ? shot.imagePrompt : shot.videoPrompt
  return !text.trim()
    ? 'none'
    : ((track === 'image' ? shot.imagePromptState : shot.videoPromptState) ??
        (shot.composed ? 'synced' : 'stale'))
}
function staleShot(shot: ScriptShot): ScriptShot {
  return {
    ...shot,
    composed: false,
    imagePromptState: shot.imagePrompt.trim() ? 'stale' : 'none',
    videoPromptState: shot.videoPrompt.trim() ? 'stale' : 'none',
  }
}
export function changeScript(
  doc: ScriptDocument,
  next: ScriptDocument,
  invalidate = true,
): ScriptDocument {
  const input = (value: ScriptDocument, shot: ScriptShot) =>
    JSON.stringify([
      value.brief,
      value.style,
      shot.duration,
      shot.description,
      shot.shotSize,
      shot.lighting,
      shot.dialogue,
      shot.sound,
      shot.camera,
      shot.emotion,
      shot.bgm,
      shot.sfx,
      shot.referenceFrame,
      shot.characterDescriptions,
      shot.characterImages,
      shot.dialogueLines,
      shot.dialogueLines?.map((line) => value.assets.find((a) => a.id === line.characterRef)),
      scriptTrackAssetIds(
        [
          shot.description,
          shot.dialogue,
          ...(shot.dialogueLines ?? []).map((line) => line.text),
          shot.imagePrompt,
          shot.videoPrompt,
        ].join('\n'),
        value.assets,
        scriptShotAssetIds(shot),
      ).map((id) => value.assets.find((a) => a.id === id)),
    ])
  return {
    ...next,
    revision: doc.revision + 1,
    shots: next.shots.map((shot) => {
      const old = doc.shots.find((s) => s.id === shot.id)
      return invalidate && (!old || input(doc, old) !== input(next, shot)) ? staleShot(shot) : shot
    }),
  }
}

export function scriptAssetMedia(a: ScriptAsset, nodes: CanvasNode[], media: MediaAsset[] = []) {
  const linked = a.imageNodeId && nodes.find((n) => n.id === a.imageNodeId && n.type === 'image')
  if (linked && !linked.data.layerComposition)
    return scriptImageMedia(linked.data.result) ? linked.data.result : undefined
  return (
    media.find((m) => m.id === a.assetId && scriptImageMedia(m)) ??
    nodes.find(
      (n) =>
        n.type === 'image' &&
        !n.data.layerComposition &&
        n.data.result?.id === a.assetId &&
        scriptImageMedia(n.data.result),
    )?.data.result
  )
}

// Applying text results can bind newly available media. Other shots sharing a replaced
// asset still need recomposition; refreshing one target must not clear their stale state.
export function bindScriptMedia(
  doc: ScriptDocument,
  nodes: CanvasNode[],
  media: MediaAsset[] = [],
  updatedShotIds: string[] = [],
): ScriptDocument {
  const changed = new Set<string>()
  const assets = doc.assets.map((asset) => {
    const assetId = scriptAssetMedia(asset, nodes, media)?.id
    if (assetId !== asset.assetId) changed.add(asset.id)
    return { ...asset, assetId }
  })
  const updated = new Set(updatedShotIds)
  return {
    ...doc,
    assets,
    shots: doc.shots.map((shot) =>
      !updated.has(shot.id) &&
      scriptTrackAssetIds(
        `${shot.imagePrompt}\n${shot.videoPrompt}`,
        assets,
        scriptShotAssetIds(shot),
      ).some((id) => changed.has(id) && !Object.hasOwn(shot.characterImages ?? {}, id))
        ? staleShot(shot)
        : shot,
    ),
  }
}

export function scriptPromptsCurrent(
  doc: ScriptDocument,
  nodes: CanvasNode[],
  media: MediaAsset[] = [],
) {
  return doc.shots.every(
    (s) =>
      s.composed &&
      s.description.trim() &&
      s.imagePrompt.trim() &&
      s.videoPrompt.trim() &&
      scriptTrackAssetIds(
        `${s.imagePrompt}\n${s.videoPrompt}`,
        doc.assets,
        scriptShotAssetIds(s),
      ).every((key) => {
        const a = doc.assets.find((item) => item.id === key)
        if (!a) return false
        const bound =
          a.kind === 'character' && s.characterImages && Object.hasOwn(s.characterImages, a.id)
            ? s.characterImages[a.id]?.assetId
            : a.assetId
        return !!bound && scriptCharacterMedia(s, a, nodes, media)?.id === bound
      }),
  )
}

export function composeScript(
  doc: ScriptDocument,
  nodes: CanvasNode[],
  media: MediaAsset[] = [],
  options?: { shotIds?: string[]; allowMissingAssets?: boolean },
): ScriptDocument {
  const selected = options?.shotIds ? new Set(options.shotIds) : null
  if (
    selected &&
    (!selected.size ||
      selected.size !== options!.shotIds!.length ||
      [...selected].some((id) => !doc.shots.some((s) => s.id === id)))
  )
    throw new Error('请选择有效镜头')
  const assets = doc.assets.map((a) => ({ ...a, assetId: scriptAssetMedia(a, nodes, media)?.id }))
  const shots = doc.shots.map((s, index) => {
    if (selected && !selected.has(s.id)) return s
    if (!s.description.trim()) throw new Error(`请填写镜头 ${index + 1} 的画面描述`)
    const refs = scriptShotAssetIds(s)
      .map((key) => assets.find((a) => a.id === key)!)
      .map((asset) => ({ ...asset, assetId: scriptCharacterMedia(s, asset, nodes, media)?.id }))
    if (!options?.allowMissingAssets && refs.some((a) => !a.assetId))
      throw new Error(`镜头 ${index + 1} 的参考资产尚未就绪`)
    // Observed composeTracks semantics: both tracks retain timing, motion and sound.
    // Only field order/specification differs; image generation is not a reduced projection.
    const line = (label: string, value: string) => {
      const v = value.trim()
      return v ? `${label}：${v}${/[。！？.!?]$/.test(v) ? '' : '。'}` : ''
    }
    const entities = (kind: ScriptAsset['kind']) =>
      refs
        .filter((a) => a.kind === kind)
        .map(
          (a) =>
            `@${a.name}${s.characterDescriptions?.[a.id]?.trim() ? `，${s.characterDescriptions[a.id]}` : ''}`,
        )
        .join('，')
    const shared = [
      line('画面内容', s.description),
      line('角色', entities('character')),
      line('场景', entities('scene')),
      line('道具', entities('prop')),
    ]
    const dialogue = scriptDialogueText(s, assets)
      .split('\n')
      .map((v) => v.trim())
      .filter(Boolean)
      .map((v) => `- ${v}`)
      .join('\n')
    const motion = [
      line('运镜', s.camera),
      line('对白与旁白', dialogue),
      line('声音', s.sound),
      line('背景音乐', s.bgm ?? ''),
      line('拟音', s.sfx ?? ''),
    ]
    const imagePrompt = [
      line('镜头规格', [s.shotSize.trim(), `${s.duration} 秒`].filter(Boolean).join('，')),
      ...shared,
      line('光影氛围', s.lighting),
      line('情绪', s.emotion ?? ''),
      ...motion,
      line('视觉风格', doc.style),
    ]
      .filter(Boolean)
      .join('\n\n')
    const videoPrompt = [
      line('时序规格', `${s.duration} 秒`),
      ...shared,
      ...motion,
      line('景别', s.shotSize),
      line('光影氛围', s.lighting),
      line('情绪', s.emotion ?? ''),
      line('视觉风格', doc.style),
    ]
      .filter(Boolean)
      .join('\n\n')
    if ([...imagePrompt].length > 8000 || [...videoPrompt].length > 8000)
      throw new Error(`镜头 ${index + 1} 的提示词过长，请精简资产描述`)
    return {
      ...s,
      imagePrompt,
      videoPrompt,
      composed: true,
      imagePromptState: 'synced' as const,
      videoPromptState: 'synced' as const,
    }
  })
  return changeScript(doc, { ...doc, shots, assets }, false)
}

export function remapScript<T extends { script?: ScriptDocument }>(
  data: T,
  ids: Map<string, string>,
): T {
  if (!data.script) return data
  return {
    ...data,
    script: {
      ...data.script,
      draft: undefined,
      shots: data.script.shots.map((shot) => ({
        ...shot,
        ...(shot.characterImages
          ? {
              characterImages: Object.fromEntries(
                Object.entries(shot.characterImages).map(([key, ref]) => [
                  key,
                  ref
                    ? {
                        assetId: ref.assetId,
                        ...(ref.imageNodeId && ids.has(ref.imageNodeId)
                          ? { imageNodeId: ids.get(ref.imageNodeId)! }
                          : {}),
                      }
                    : null,
                ]),
              ),
            }
          : {}),
        ...(shot.referenceFrame
          ? {
              referenceFrame: {
                assetId: shot.referenceFrame.assetId,
                ...(shot.referenceFrame.imageNodeId && ids.has(shot.referenceFrame.imageNodeId)
                  ? { imageNodeId: ids.get(shot.referenceFrame.imageNodeId)! }
                  : {}),
              },
            }
          : {}),
      })),
      assets: data.script.assets.map((a) => ({
        ...a,
        imageNodeId: a.imageNodeId ? ids.get(a.imageNodeId) : undefined,
      })),
    },
  }
}

export function scriptCSV(doc: ScriptDocument) {
  const cell = (s: string | number) =>
    `"${String(s)
      .replace(/^[\t\r ]*[=+@-]/, "'$&")
      .replaceAll('"', '""')}"`
  const labels = { character: '角色', scene: '场景', prop: '道具' }
  const references = (shot: ScriptShot, kind: ScriptAsset['kind']) =>
    shot.assetIds
      .flatMap((id) => {
        const asset = doc.assets.find((a) => a.id === id && a.kind === kind)
        return asset ? [asset.name] : []
      })
      .join('、')
  const characters = (shot: ScriptShot) =>
    shot.assetIds.flatMap((id) => {
      const asset = doc.assets.find((a) => a.id === id && a.kind === 'character')
      return asset ? [asset] : []
    })
  const roleCount = Math.max(1, ...doc.shots.map((shot) => characters(shot).length))
  const hasSourceTime = doc.shots.some((shot) => shot.sourceStart !== undefined)
  const rows: (string | number)[][] = [
    [
      '镜号',
      ...(hasSourceTime ? ['来源视频节点 ID', '来源开始（秒）', '来源结束（秒）'] : []),
      '时长',
      '画面描述',
      '景别',
      '情绪',
      '参考帧素材 ID',
      '参考帧节点 ID',
      '光影',
      '对白·旁白',
      '结构对白',
      '音效',
      '背景音乐',
      '拟音',
      '运镜',
      '角色',
      ...Array.from({ length: roleCount }, (_, index) => [
        `角色${index + 1}`,
        `角色描述${index + 1}`,
        `角色图${index + 1}素材 ID`,
      ]).flat(),
      '场景',
      '道具',
      '资产引用 ID',
      '图片提示词',
      '视频提示词',
    ],
    ...doc.shots.map((shot, index) => [
      index + 1,
      ...(hasSourceTime
        ? [shot.sourceVideoNodeId ?? '', shot.sourceStart ?? '', shot.sourceEnd ?? '']
        : []),
      shot.duration,
      shot.description,
      shot.shotSize,
      shot.emotion ?? '',
      shot.referenceFrame?.assetId ?? '',
      shot.referenceFrame?.imageNodeId ?? '',
      shot.lighting,
      scriptDialogueText(shot, doc.assets),
      shot.dialogueLines ? JSON.stringify(shot.dialogueLines) : '',
      shot.sound,
      shot.bgm ?? '',
      shot.sfx ?? '',
      shot.camera,
      references(shot, 'character'),
      ...Array.from({ length: roleCount }, (_, index) => {
        const role = characters(shot)[index]
        return [
          role?.name ?? '',
          role ? scriptCharacterDescription(shot, role) : '',
          role
            ? Object.hasOwn(shot.characterImages ?? {}, role.id)
              ? (shot.characterImages?.[role.id]?.assetId ?? '')
              : (role.assetId ?? '')
            : '',
        ]
      }).flat(),
      references(shot, 'scene'),
      references(shot, 'prop'),
      shot.assetIds.join('、'),
      shot.imagePrompt,
      shot.videoPrompt,
    ]),
    [],
    ['资产'],
    ['资产 ID', '类型', '名称', '描述', '素材 ID', '图片节点 ID'],
    ...doc.assets.map((asset) => [
      asset.id,
      labels[asset.kind],
      asset.name,
      asset.description,
      asset.assetId ?? '',
      asset.imageNodeId ?? '',
    ]),
  ]
  return '\ufeff' + rows.map((row) => row.map(cell).join(',')).join('\r\n')
}
