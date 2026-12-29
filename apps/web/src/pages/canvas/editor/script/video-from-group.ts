import type { CanvasDocument, CanvasNode } from '@/pages/canvas/editor/document'
import type { GenerationSettings, ModelTemplate } from '@opengencanvas/client/lib/models/parameters'
import { scriptOutputGraph } from './outputs'
import { scriptStructuredPrompt } from './output-prompt'
import { scriptDialogueText } from './document'

export function videoFromScriptImageGroup(
  group: CanvasNode,
  current: CanvasDocument,
  model: ModelTemplate,
  settings: GenerationSettings,
  catalog: ModelTemplate[],
) {
  const source = group.data.group?.scriptSource
  const script = current.nodes.find((node) => node.id === source?.nodeId && node.type === 'script')
  if (!source || source.kind !== 'image' || !script?.data.script) throw new Error('来源脚本不存在')
  const newer = current.nodes.some(
    (node) =>
      node.data.group?.scriptSource?.nodeId === source.nodeId &&
      node.data.group.scriptSource.kind === 'image' &&
      (node.data.group.scriptSource.sequence ?? 0) > (source.sequence ?? 0),
  )
  if (newer) throw new Error('此分镜组已被新版本替代，请使用最新分镜组')
  if (
    model.kind !== 'video' ||
    !model.canGenerate ||
    (model.maxImages ?? 0) < 1 ||
    (model.minImages ?? 0) > 1 ||
    (model.minVideos ?? 0) > 0
  )
    throw new Error('请选择支持图片输入的视频模型')
  const pairs = group.data.group!.members.flatMap((id, index) => {
    const frame = current.nodes.find(
        (node) =>
          node.id === id &&
          node.type === 'image' &&
          !!node.data.result &&
          !node.data.layerComposition,
      ),
      shot = script.data.script!.shots.find((shot) => shot.id === source.itemIds[index])
    return frame && shot ? [{ frame, shot }] : []
  })
  if (!pairs.length) throw new Error('此组尚无与镜头匹配的已生成图片')
  pairs.sort(
    (a, b) => script.data.script!.shots.indexOf(a.shot) - script.data.script!.shots.indexOf(b.shot),
  )
  const promptFor = (shot: (typeof pairs)[number]['shot']) =>
    shot.videoPrompt.trim() ||
    scriptStructuredPrompt(
      { ...script.data.script!, assets: [] },
      {
        ...shot,
        assetIds: [],
        dialogueLines: undefined,
        dialogue: scriptDialogueText(shot, script.data.script!.assets),
      },
      'video',
      script.data.script!.style,
    )
  // A real generated frame already owns visual identity. Do not build an unused
  // asset-reference prompt first: long asset descriptions can reject valid motion
  // text, and referenced asset nodes must not become extra video inputs.
  const projected: CanvasNode = {
    ...script,
    data: {
      ...script.data,
      script: {
        ...script.data.script,
        assets: [],
        shots: script.data.script.shots.map((shot) => ({
          ...shot,
          assetIds: [],
          videoPrompt: promptFor(shot),
        })),
      },
    },
  }
  const result = scriptOutputGraph(projected, current, 'video', model, catalog, {
    shotIds: pairs.map((p) => p.shot.id),
    settings,
    promptMode: 'composed',
    grouped: true,
    imageVersionIds: Object.fromEntries(
      pairs.map(({ frame, shot }) => [shot.id, frame.data.result!.id]),
    ),
  })

  return result
}
