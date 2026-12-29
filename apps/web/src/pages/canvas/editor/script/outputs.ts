import type { CanvasDocument, CanvasNode } from '@/pages/canvas/editor/document'
import type { ScriptDocument } from '@/types/script'
import type { MediaAsset } from '@/types/media'
import {
  selectModel,
  validValue,
  type GenerationSettings,
  type ModelTemplate,
} from '@opengencanvas/client/lib/models/parameters'
import {
  changeScript,
  scriptAssetMedia,
  scriptCharacterMedia,
  scriptPromptsCurrent,
  scriptReferenceFrame,
} from './document'
import { promptReferences, renderPrompt } from '@/pages/canvas/editor/prompt'
import { scriptPromptParts } from './prompt'
import { imageResultPosition } from '@/pages/canvas/editor/image/result-position'
import { groupBounds } from '@/pages/canvas/editor/groups/commands'
import { defaultGroupColor } from '@/pages/canvas/editor/groups/policy'
import { memberIds } from '@/pages/canvas/editor/groups/membership'
import { scriptStructuredPrompt, scriptOutputAssetIds } from './output-prompt'
import { scriptOutputEligibility } from './output-options'
import { bindScriptOutputs, scriptMediaVersions } from './versions'
import { nodePolicies } from '@/pages/canvas/editor/nodes/builtins'

export type ScriptOutputOptions = {
  shotIds?: string[]
  settings?: GenerationSettings
  style?: string
  promptMode?: 'structured' | 'composed'
  grouped?: boolean
  durations?: Record<string, number>
  imageVersionIds?: Record<string, string>
}
export type ScriptAssetOutputOptions = {
  assetIds?: string[]
  settings?: GenerationSettings
  style?: string
  grouped?: boolean
  skipNodeIds?: string[]
}

function selectedItems<T extends { id: string }>(
  items: T[],
  ids: string[] | undefined,
  name: string,
) {
  if (!ids) return items
  if (
    !ids.length ||
    new Set(ids).size !== ids.length ||
    ids.some((id) => !items.some((item) => item.id === id))
  )
    throw new Error(`请选择有效的${name}`)
  return ids.map((id) => items.find((item) => item.id === id)!)
}

function outputName(source: CanvasNode, suffix: string) {
  return [...source.name].slice(0, 200 - [...suffix].length).join('') + suffix
}

function addOutputGroup(
  source: CanvasNode,
  graph: CanvasDocument,
  current: CanvasNode[],
  outputs: string[],
  itemIds: string[],
  kind: 'assets' | 'image' | 'video',
  catalog: ModelTemplate[],
  sourceImageVersionIds?: (string | null)[],
) {
  const members = outputs.map((id) => graph.nodes.find((node) => node.id === id)!).filter(Boolean)
  if (members.length !== outputs.length || !members.length)
    throw new Error('请在已有资产分组中继续生成')
  const columns = Math.ceil(Math.sqrt(members.length))
  const sizes = members.map((node) => nodePolicies.get(node.type).size(node, catalog))
  const width = Math.max(...sizes.map((size) => size.width)) + 96
  const height = Math.max(...sizes.map((size) => size.height)) + 96
  members.forEach((node, index) => {
    node.position = {
      x: source.position.x + 560 + (index % columns) * width,
      y: source.position.y + Math.floor(index / columns) * height,
    }
  })
  const sequence =
    Math.max(
      0,
      ...current.flatMap((node) =>
        node.data.group?.scriptSource?.nodeId === source.id &&
        node.data.group.scriptSource.kind === kind
          ? [node.data.group.scriptSource.sequence ?? 0]
          : [],
      ),
    ) + 1
  if (!Number.isSafeInteger(sequence)) throw new Error('分组版本数量已达上限')
  const group: CanvasNode = {
    id: crypto.randomUUID(),
    type: 'group',
    schemaVersion: 1,
    name: outputName(
      source,
      ` · ${kind === 'assets' ? '资产' : kind === 'image' ? '分镜' : '视频'}`,
    ),
    ...groupBounds(members, catalog),
    data: {
      text: '',
      prompt: '',
      group: {
        members: [...outputs],
        color: defaultGroupColor,
        scriptSource: {
          sequence,
          nodeId: source.id,
          revision: source.data.script!.revision,
          kind,
          itemIds: [...itemIds],
          ...(sourceImageVersionIds?.some(Boolean) ? { sourceImageVersionIds } : {}),
        },
      },
    },
  }
  const referenceNodes = graph.nodes.filter((node) => !outputs.includes(node.id))
  const position = imageResultPosition(source, group, [...current, ...referenceNodes], catalog)
  const offset = { x: position.x - group.position.x, y: position.y - group.position.y }
  group.position = position
  members.forEach((node) => {
    node.position = { x: node.position.x + offset.x, y: node.position.y + offset.y }
  })
  graph.nodes.unshift(group)
  return group.id
}

export function prepareScriptAssets(
  source: CanvasNode,
  nodes: CanvasNode[],
  model?: ModelTemplate,
  catalog: ModelTemplate[] = [],
  options?: ScriptAssetOutputOptions,
) {
  const doc = source.data.script!
  const selected = selectedItems(doc.assets, options?.assetIds, '资产')
  const selectedIds = new Set(selected.map((asset) => asset.id))
  const created: CanvasNode[] = []
  const outputs: string[] = [],
    items: string[] = [],
    reused: string[] = []
  const skipped = new Set(options?.skipNodeIds)
  const assets = doc.assets.map((a, index) => {
    if (!selectedIds.has(a.id) || scriptAssetMedia(a, nodes, source.data.scriptAssets)) return a
    const existing = nodes.find((node) => node.id === a.imageNodeId && node.type === 'image')
    if (existing) {
      if (options && !skipped.has(existing.id) && !outputs.includes(existing.id)) {
        outputs.push(existing.id)
        items.push(a.id)
        reused.push(existing.id)
      }
      return a
    }
    const imageNodeId = crypto.randomUUID()
    const node: CanvasNode = {
      id: imageNodeId,
      type: 'image',
      schemaVersion: 1,
      name: a.name,
      position: {
        x: source.position.x + 560 + (index % 3) * 560,
        y: source.position.y + Math.floor(index / 3) * 420,
      },
      data: {
        text: '',
        prompt: [a.description || a.name, options?.style ?? doc.style].filter(Boolean).join('\n'),
        ...(options?.settings
          ? { generation: structuredClone(options.settings) }
          : model
            ? { generation: selectModel(undefined, model) }
            : {}),
      },
    }
    node.position = imageResultPosition(source, node, [...nodes, ...created], catalog)
    created.push(node)
    outputs.push(node.id)
    items.push(a.id)
    return { ...a, imageNodeId }
  })
  if (!outputs.length)
    throw new Error(options ? '选中资产均已完成或正在处理中' : '资产均已绑定图片或已有待生成节点')
  const createdIds = created.map((node) => node.id)
  if (options?.assetIds) {
    const pairs = outputs
      .map((id, index) => ({ id, itemId: items[index] }))
      .sort((a, b) => options.assetIds!.indexOf(a.itemId) - options.assetIds!.indexOf(b.itemId))
    outputs.splice(0, outputs.length, ...pairs.map((pair) => pair.id))
    items.splice(0, items.length, ...pairs.map((pair) => pair.itemId))
  }
  const script = created.length ? changeScript(doc, { ...doc, assets }) : doc
  const updatedSource = { ...source, data: { ...source.data, script } }
  const graph: CanvasDocument = { nodes: created, edges: [] }
  let groupId: string | undefined
  if (options?.grouped) {
    // Existing drafts retain their position, model, input and original membership.
    // New nodes may form a new group while reused drafts stay where they are.
    const newOutputs = outputs.filter((id) => createdIds.includes(id))
    if (newOutputs.length) {
      const newItems = newOutputs.map((id) => items[outputs.indexOf(id)])
      groupId = addOutputGroup(updatedSource, graph, nodes, newOutputs, newItems, 'assets', catalog)
    } else groupId = nodes.find((node) => outputs.every((id) => memberIds(node).includes(id)))?.id
  }

  return {
    script,
    graph,
    outputs,
    created: createdIds,
    reused,
    groupId,
    scriptView: source.data.scriptView,
  }
}

export function scriptOutputGraph(
  source: CanvasNode,
  current: CanvasDocument,
  kind: 'image' | 'video',
  model?: ModelTemplate,
  catalog: ModelTemplate[] = [],
  options?: ScriptOutputOptions,
) {
  const doc: ScriptDocument = source.data.script!
  const shots = selectedItems(doc.shots, options?.shotIds, '镜头')
  if (!options && !scriptPromptsCurrent(doc, current.nodes, source.data.scriptAssets))
    throw new Error('请先完成镜头、资产和提示词合成')
  const eligibility = scriptOutputEligibility(source, current, kind, model, options)
  const errors = eligibility.errors.filter((error) => model || error !== '请选择模型')
  if (errors.length) throw new Error(errors[0])
  const graph: CanvasDocument = { nodes: [], edges: [] }
  const outputs: string[] = []
  const references = new Map<string, string>()
  const pinnedAssetIds = new Set(
    shots.flatMap((shot) => [
      ...(shot.referenceFrame ? [shot.referenceFrame.assetId] : []),
      ...Object.values(shot.characterImages ?? {}).flatMap((image) =>
        image ? [image.assetId] : [],
      ),
      ...(options?.imageVersionIds?.[shot.id] ? [options.imageVersionIds[shot.id]] : []),
    ]),
  )
  const reference = (media: MediaAsset, name: string, snapshot = false) => {
    snapshot ||= pinnedAssetIds.has(media.id)
    let id = references.get(media.id)
    if (id) return id
    id = snapshot
      ? undefined
      : current.nodes.find(
          (n) => n.type === 'image' && !n.data.layerComposition && n.data.result?.id === media.id,
        )?.id
    if (!id) {
      id = crypto.randomUUID()
      const node: CanvasNode = {
        id,
        type: 'image',
        schemaVersion: 1,
        name,
        position: { x: source.position.x + 560, y: source.position.y + references.size * 340 },
        data: { text: '', prompt: '', result: media },
      }
      node.position = imageResultPosition(source, node, [...current.nodes, ...graph.nodes], catalog)
      graph.nodes.push(node)
    }
    references.set(media.id, id)
    return id
  }
  shots.forEach((shot) => {
    const index = doc.shots.findIndex((item) => item.id === shot.id)
    const durationValue = options?.durations?.[shot.id] ?? shot.duration
    if (!shot.description.trim()) throw new Error(`请填写镜头 ${index + 1} 的画面描述`)
    const settings = options?.settings
      ? structuredClone(options.settings)
      : model
        ? selectModel(undefined, model)
        : undefined
    if (model && settings && (model.kind !== kind || model.id !== settings.modelId))
      throw new Error('所选模型与输出类型不一致')
    if (kind === 'video' && model && settings) {
      const duration = model.fields.find((field) => field.key === 'duration')
      if (duration) {
        if (!validValue(duration, durationValue))
          throw new Error(`当前模型不支持镜头 ${index + 1} 的 ${durationValue} 秒时长`)
        settings.parameters.duration = durationValue
      }
    }
    const useStructured = options?.promptMode === 'structured'
    let prompt = useStructured
      ? scriptStructuredPrompt(
          doc,
          { ...shot, duration: durationValue },
          kind,
          options?.style ?? doc.style,
        )
      : kind === 'image'
        ? shot.imagePrompt
        : shot.videoPrompt
    if (!prompt.trim())
      throw new Error(`镜头 ${index + 1} 尚无${kind === 'image' ? '图片' : '视频'}提示词`)
    if (!useStructured && options?.style?.trim() && options.style !== doc.style)
      prompt += `\n\n视觉风格：${options.style.trim()}`
    const id = crypto.randomUUID()
    outputs.push(id)
    const result: CanvasNode = {
      id,
      type: kind,
      schemaVersion: 1,
      name: outputName(source, ` · 镜头 ${index + 1}`),
      position: {
        x: source.position.x + 1120 + (index % 3) * 560,
        y: source.position.y + Math.floor(index / 3) * 420,
      },
      data: { text: '', prompt, ...(settings ? { generation: settings } : {}) },
    }
    result.position = imageResultPosition(
      source,
      result,
      [...current.nodes, ...graph.nodes],
      catalog,
    )
    graph.nodes.push(result)
    const seen = new Set<string>()
    const bindings: Parameters<typeof scriptPromptParts>[1] = []
    let referenceFrameId: string | undefined
    const versionId = kind === 'video' ? options?.imageVersionIds?.[shot.id] : undefined
    const frame = versionId
      ? scriptMediaVersions(source, current.nodes, shot.id, 'image').find(
          (version) => version.id === versionId,
        )?.media
      : undefined
    if (versionId && !frame) throw new Error(`镜头 ${index + 1} 的指定图片版本不可用`)
    if (frame) {
      // Freeze the selected asset in a separate resource node. A later rerun of
      // the original image node cannot silently change this video's first frame.
      const frameId = reference(frame, `镜头 ${index + 1} · 首帧`, true)
      graph.edges.push({ id: crypto.randomUUID(), source: frameId, target: id, order: 0 })
      result.data.promptParts = [
        { type: 'text', text: '以' },
        { type: 'reference', nodeId: frameId },
        { type: 'text', text: `作为首帧。\n${prompt}` },
      ]
    } else if (shot.referenceFrame) {
      const media = scriptReferenceFrame(shot, current.nodes, source.data.scriptAssets)
      if (!media) throw new Error(`镜头 ${index + 1} 的参考帧不可用`)
      referenceFrameId = reference(media, `镜头 ${index + 1} · 参考帧`, true)
      seen.add(media.id)
      graph.edges.push({ id: crypto.randomUUID(), source: referenceFrameId, target: id, order: 0 })
    }
    for (const key of frame ? [] : scriptOutputAssetIds(doc, shot, prompt)) {
      const asset = doc.assets.find((item) => item.id === key)!
      const media = scriptCharacterMedia(shot, asset, current.nodes, source.data.scriptAssets)
      if (!media) {
        if (useStructured) continue
        throw new Error(`镜头 ${index + 1} 的参考资产「${asset.name}」尚未就绪`)
      }
      const referenceId = reference(media, asset.name)
      bindings.push({ asset, nodeId: referenceId })
      if (seen.has(media.id)) continue
      seen.add(media.id)
      graph.edges.push({
        id: crypto.randomUUID(),
        source: referenceId,
        target: id,
        order: seen.size - 1,
      })
    }
    if (!frame)
      result.data.promptParts = [
        ...(referenceFrameId
          ? [
              { type: 'text' as const, text: '画面参考' },
              { type: 'reference' as const, nodeId: referenceFrameId },
              { type: 'text' as const, text: '。\n' },
            ]
          : []),
        ...scriptPromptParts(prompt, bindings),
      ]
    result.data.prompt = renderPrompt(
      result.data.promptParts!,
      promptReferences(
        { nodes: [...current.nodes, ...graph.nodes], edges: [...current.edges, ...graph.edges] },
        id,
      ),
    )
    if ([...result.data.prompt].length > (model?.promptLimit ?? 10000))
      throw new Error(`镜头 ${index + 1} 的提示词过长，请精简内容与资产描述`)
  })
  const groupId = options?.grouped
    ? addOutputGroup(
        source,
        graph,
        current.nodes,
        outputs,
        shots.map((shot) => shot.id),
        kind,
        catalog,
        kind === 'video'
          ? shots.map((shot) => options?.imageVersionIds?.[shot.id] ?? null)
          : undefined,
      )
    : undefined
  const scriptView = bindScriptOutputs(
    source,
    current.nodes,
    outputs.map((nodeId, index) => ({
      nodeId,
      shotId: shots[index].id,
      kind,
      ...(kind === 'video' && options?.imageVersionIds?.[shots[index].id]
        ? { sourceImageVersionId: options.imageVersionIds[shots[index].id] }
        : {}),
    })),
  )
  return { graph, outputs, groupId, scriptView }
}
