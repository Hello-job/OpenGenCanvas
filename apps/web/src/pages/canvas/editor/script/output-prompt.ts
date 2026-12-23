import { scriptDialogueText, scriptCharacterDescription, scriptShotAssetIds } from './document'
import type { ScriptDocument, ScriptShot } from '@/types/script'
import { scriptTrackAssetIds } from './prompt'

export function scriptOutputAssetIds(doc: ScriptDocument, shot: ScriptShot, prompt: string) {
  return scriptTrackAssetIds(prompt, doc.assets, scriptShotAssetIds(shot))
}

export function scriptStructuredPrompt(
  doc: ScriptDocument,
  shot: ScriptShot,
  kind: 'image' | 'video',
  style: string,
) {
  const assets = scriptOutputAssetIds(doc, shot, shot.description)
    .map((id) => doc.assets.find((asset) => asset.id === id)!)
    .filter(Boolean)
  const role = { character: '角色', scene: '场景', prop: '道具' }
  return [
    `镜头规格：${[shot.shotSize, `${shot.duration} 秒`].filter(Boolean).join('，')}`,
    `画面内容：${shot.description}`,
    ...assets.map(
      (asset) =>
        `${role[asset.kind]}：@${asset.name}${scriptCharacterDescription(shot, asset).trim() ? `，${scriptCharacterDescription(shot, asset).trim()}` : ''}`,
    ),
    shot.emotion && `情绪：${shot.emotion}`,
    shot.lighting && `光影氛围：${shot.lighting}`,
    shot.camera && `运镜：${shot.camera}`,
    scriptDialogueText(shot, doc.assets) && `对白与旁白：${scriptDialogueText(shot, doc.assets)}`,
    shot.sound && `声音：${shot.sound}`,
    shot.bgm && `背景音乐：${shot.bgm}`,
    shot.sfx && `拟音：${shot.sfx}`,
    style && `视觉风格：${style}`,
    kind === 'video' && `时序规格：${shot.duration} 秒`,
  ]
    .filter(Boolean)
    .join('\n\n')
}
