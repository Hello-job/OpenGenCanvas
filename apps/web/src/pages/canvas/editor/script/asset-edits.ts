import { changeScript } from './document'
import type { ScriptAsset, ScriptDocument, ScriptShot } from '@/types/script'

// Preview literal replacements in both script fields and stored prompts before renaming.
const textFields = {
  description: '画面',
  shotSize: '景别',
  emotion: '情绪',
  lighting: '光影',
  dialogue: '对白',
  sound: '音效',
  camera: '运镜',
  bgm: '背景音乐',
  sfx: '音效细节',
  imagePrompt: '图片提示词',
  videoPrompt: '视频提示词',
} as const

type TextField = keyof typeof textFields
export type ScriptAssetTextChange = {
  shotId: string
  shotNumber: number
  field: string
  before: string
  after: string
}
export type ScriptAssetRename = {
  assetId: string
  beforeName: string
  name: string
  fingerprint: string
  changes: ScriptAssetTextChange[]
}
export type ScriptAssetDeleteMode = 'keep_text' | 'clear_refs'

export function scriptAssetEditFingerprint(doc: ScriptDocument) {
  return JSON.stringify(doc)
}
function requiredAsset(doc: ScriptDocument, assetId: string) {
  const asset = doc.assets.find((a) => a.id === assetId)
  if (!asset) throw new Error('资产已删除，请重新打开')
  return asset
}
function nameOK(name: string) {
  if (!name || [...name].length > 200 || name.includes('\0'))
    throw new Error('名称不能为空，且最多 200 个字符')
}
function replaceShot(shot: ScriptShot, oldName: string, name: string) {
  const next = { ...shot }
  for (const field of Object.keys(textFields) as TextField[]) {
    const value = shot[field]
    if (typeof value === 'string') next[field] = value.replaceAll(oldName, name)
  }
  if (shot.characterDescriptions)
    next.characterDescriptions = Object.fromEntries(
      Object.entries(shot.characterDescriptions).map(([id, value]) => [
        id,
        value.replaceAll(oldName, name),
      ]),
    )
  if (shot.dialogueLines)
    next.dialogueLines = shot.dialogueLines.map((line) => ({
      ...line,
      text: line.text.replaceAll(oldName, name),
    }))
  return next
}
export function previewScriptAssetRename(
  doc: ScriptDocument,
  assetId: string,
  requestedName: string,
): ScriptAssetRename {
  const asset = requiredAsset(doc, assetId),
    name = requestedName.trim(),
    changes: ScriptAssetTextChange[] = []
  nameOK(name)
  for (const [index, shot] of doc.shots.entries()) {
    const next = replaceShot(shot, asset.name, name)
    const add = (field: string, before: string, after: string) => {
      if (before !== after)
        changes.push({ shotId: shot.id, shotNumber: index + 1, field, before, after })
    }
    for (const field of Object.keys(textFields) as TextField[])
      add(textFields[field], shot[field] ?? '', next[field] ?? '')
    for (const [id, value] of Object.entries(shot.characterDescriptions ?? {}))
      add(
        `角色描述 · ${doc.assets.find((a) => a.id === id)?.name ?? id}`,
        value,
        next.characterDescriptions![id],
      )
    for (const [lineIndex, line] of (shot.dialogueLines ?? []).entries())
      add(`对白 ${lineIndex + 1}`, line.text, next.dialogueLines![lineIndex].text)
  }
  return {
    assetId,
    beforeName: asset.name,
    name,
    fingerprint: scriptAssetEditFingerprint(doc),
    changes,
  }
}
function stale(shot: ScriptShot): ScriptShot {
  return {
    ...shot,
    composed: false,
    imagePromptState: shot.imagePrompt.trim() ? 'stale' : 'none',
    videoPromptState: shot.videoPrompt.trim() ? 'stale' : 'none',
  }
}
export function renameScriptAsset(doc: ScriptDocument, preview: ScriptAssetRename): ScriptDocument {
  if (scriptAssetEditFingerprint(doc) !== preview.fingerprint)
    throw new Error('脚本已更新，请重新核对替换预览')
  const asset = requiredAsset(doc, preview.assetId)
  nameOK(preview.name)
  if (asset.name === preview.name) return doc
  const touched = new Set(preview.changes.map((change) => change.shotId))
  return changeScript(doc, {
    ...doc,
    assets: doc.assets.map((a) => (a.id === asset.id ? { ...a, name: preview.name } : a)),
    shots: doc.shots.map((shot) => {
      const next = replaceShot(shot, asset.name, preview.name)
      return touched.has(shot.id) || shot.dialogueLines?.some((l) => l.characterRef === asset.id)
        ? stale(next)
        : next
    }),
  })
}
export function scriptAssetReferencingShots(doc: ScriptDocument, assetId: string) {
  const asset = requiredAsset(doc, assetId)
  return doc.shots.filter(
    (shot) =>
      shot.assetIds.includes(asset.id) ||
      Object.hasOwn(shot.characterDescriptions ?? {}, asset.id) ||
      Object.hasOwn(shot.characterImages ?? {}, asset.id) ||
      Object.values(shot.characterDescriptions ?? {}).some((text) => text.includes(asset.name)) ||
      shot.dialogueLines?.some((line) => line.characterRef === asset.id) ||
      Object.keys(textFields).some((field) => {
        const text = shot[field as TextField]
        return !!text && (text.includes(asset.name) || text.includes(`@${asset.id}`))
      }) ||
      shot.dialogueLines?.some(
        (line) => line.text.includes(asset.name) || line.text.includes(`@${asset.id}`),
      ),
  )
}
function removeMentions(
  text: string,
  asset: ScriptAsset,
  mode: ScriptAssetDeleteMode,
  assets: ScriptAsset[],
) {
  const aliases = assets
    .flatMap((a) =>
      [a.name, a.id].map((name) => ({
        token: `@${name}`,
        id: a.id,
      })),
    )
    .sort((a, b) => b.token.length - a.token.length)
  const quotes: Record<string, string> = { '“': '”', '「': '」', '『': '』', '"': '"' }
  let result = '',
    closing = ''
  for (let i = 0; i < text.length;) {
    const char = text[i]
    if (closing) {
      result += char
      if (char === closing && text[i - 1] !== '\\') closing = ''
      i++
      continue
    }
    if (quotes[char]) {
      closing = quotes[char]
      result += char
      i++
      continue
    }
    const match = aliases.find((a) => text.startsWith(a.token, i))
    if (match) {
      result += match.id === asset.id ? (mode === 'keep_text' ? asset.name : '') : match.token
      i += match.token.length
    } else {
      result += char
      i++
    }
  }
  return result
}
export function deleteScriptAsset(
  doc: ScriptDocument,
  assetId: string,
  mode: ScriptAssetDeleteMode,
  fingerprint: string,
): ScriptDocument {
  if (scriptAssetEditFingerprint(doc) !== fingerprint)
    throw new Error('脚本已更新，请重新核对受影响镜头')
  const asset = requiredAsset(doc, assetId)
  if (mode === 'clear_refs' && asset.kind === 'prop') throw new Error('道具仅支持删除后保留文字')
  const touched = new Set(scriptAssetReferencingShots(doc, asset.id).map((s) => s.id))
  return changeScript(doc, {
    ...doc,
    assets: doc.assets.filter((a) => a.id !== assetId),
    shots: doc.shots.map((shot) => {
      if (!touched.has(shot.id)) return shot
      const next = { ...shot, assetIds: shot.assetIds.filter((id) => id !== asset.id) }
      for (const field of Object.keys(textFields) as TextField[]) {
        const value = shot[field]
        if (typeof value === 'string') next[field] = removeMentions(value, asset, mode, doc.assets)
      }
      if (shot.characterImages)
        next.characterImages = Object.fromEntries(
          Object.entries(shot.characterImages).filter(([id]) => id !== asset.id),
        )
      if (shot.characterDescriptions)
        next.characterDescriptions = Object.fromEntries(
          Object.entries(shot.characterDescriptions)
            .filter(([id]) => id !== asset.id)
            .map(([id, value]) => [id, removeMentions(value, asset, mode, doc.assets)]),
        )
      if (shot.dialogueLines)
        next.dialogueLines = shot.dialogueLines.map((line) => {
          const text = removeMentions(line.text, asset, mode, doc.assets)
          if (line.characterRef !== asset.id) return { ...line, text }
          // No dangling entity IDs are allowed in our saved contract. Preserve
          // the speaker as text for keep_text; never delete the spoken words.
          return {
            ...line,
            characterRef: undefined,
            text: mode === 'keep_text' ? `${asset.name}：${text}` : text,
          }
        })
      return stale(next)
    }),
  })
}
