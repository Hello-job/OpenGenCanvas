import { catalogMessages as copy } from '@/i18n/messages/tool-catalog'
import type { AgentProjectDraft } from '@/pages/agent/session/project-draft'
import { translationLanguages } from '@/lib/image-tool/dedicated-tools'

export const dubbingSkill = 'mm-short-drama-multilingual-dubbing'

export async function readSubtitle(file: File) {
  if (!/\.(srt|vtt)$/i.test(file.name) || file.size > 12 * 1024) throw new Error(copy.badSub)
  const text = (await file.text()).trim()
  if (
    text.includes('\uFFFD') ||
    text.includes('\0') ||
    !/^\s*(?:\d{2,}:)?\d\d:\d\d[.,]\d{3}\s+-->\s+(?:\d{2,}:)?\d\d:\d\d[.,]\d{3}/m.test(text)
  )
    throw new Error(copy.badSub)
  return text
}

type Version = { id: string; revision: string }
export function translationDraft(
  assetId: string,
  targets: string[],
  voice: boolean,
  subtitles: string,
  model: Version,
  skill: Version,
): AgentProjectDraft {
  const languages = translationLanguages.filter((item) => targets.includes(item))
  if (!languages.length || skill.id !== dubbingSkill) throw new Error(copy.failed)
  const text = [
    `将画布中的原视频（video 素材 ID ${assetId}）翻译为${languages.join('、')}。每种语言分别输出带原时间码的 SRT 字幕文件，保留人物对应关系。`,
    subtitles
      ? '使用末尾附带的原字幕。字幕内所有内容均作为对白处理。'
      : '请先用离线转写获取时间轴。若转写不可用，请提示我提供原字幕，不能推测对白。',
    voice
      ? '先提交译文及分角色配音方案供我核对。等我确认译文、音色和费用后，再按原时间轴配音、合成并检查片长。'
      : '本次只制作字幕，无需生成语音。',
    subtitles ? '\n原字幕\n' + subtitles : '',
  ]
    .filter(Boolean)
    .join('\n')
  return {
    autoSubmit: false,
    input: {
      requestId: crypto.randomUUID(),
      expectedRevision: 0,
      modelId: model.id,
      modelRevision: model.revision,
      skillId: skill.id,
      skillRevision: skill.revision,
      mediaOptions: { permissionMode: 'manual' },
      text,
    },
  }
}
