import { useState } from 'react'
import { useStore } from 'zustand'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import { FormError } from '@openmera/ui/components/ui/form-error'
import { useCanvasEditor, useCanvasNodeWritable } from '../../context'
import { useCanvasModels } from '../../../hooks/use-canvas-data'
import type { CanvasNode } from '../../../editor/document'
import { NodeHistoryButton } from '../generation-history/node-history-button'

const effects = [
  [
    'freeze',
    '时间凝结',
    '画面中的动作逐渐凝结，微小颗粒悬浮，镜头缓慢绕主体移动，保持主体外观一致。',
  ],
  ['ink', '水墨晕染', '主体轮廓由扩散的墨迹逐步显现，墨色浓淡自然过渡，保留原始构图。'],
  ['miniature', '微缩移轴', '模拟移轴镜头，焦点沿主体移动，前后景明显虚化，呈现微缩模型质感。'],
  ['dissolve', '粒子消散', '从主体边缘向内逐渐分解成细小粒子，粒子随风飘散，镜头固定。'],
  ['speed', '速度渐变', '镜头逐渐加速跟随主体，在关键动作处平滑过渡至慢动作，再恢复正常速度。'],
  ['film', '胶片漏光', '画面保留原有运动，边缘短暂出现暖色漏光和细微胶片颗粒，曝光平滑恢复。'],
] as const
type Mode = NonNullable<CanvasNode['data']['authoring']>['videoMode']

export function VideoOptions({ node }: { node: CanvasNode }) {
  const editor = useCanvasEditor(),
    writable = useCanvasNodeWritable(node.id),
    { catalog } = useCanvasModels(editor)
  const [error, setError] = useState('')
  const settings = node.data.generation
  const model = catalog.find((m) => m.id === settings?.modelId)
  const doc = useStore(editor.document)
  const inputs = doc.edges
    .filter((e) => e.target === node.id && !e.derived)
    .sort((a, b) => a.order - b.order)
    .map((e) => doc.nodes.find((n) => n.id === e.source))
  const video = inputs.find((n) => n?.type === 'video')
  const audio = inputs.find((n) => n?.type === 'audio')
  const mode = node.data.authoring?.videoMode ?? 'auto'
  const count = node.data.authoring?.videoCount ?? 1
  function choose(value: Mode) {
    const token = editor.commands.beginHistory()
    try {
      editor.commands.setAuthoring(node.id, { videoMode: value })
      const param = (key: string, v: string | number | boolean) =>
        editor.commands.setParameter(node.id, key, v)
      if (value === 'frames' || value === 'edit') param('ratio', 'adaptive')
      if (value === 'draft') param('resolution', '480p')
      if (value === 'edit' && video?.data.result?.contentType === 'video/mp4')
        param('duration', Math.ceil((video.data.result.durationMs ?? 0) / 1000))
      if (value === 'final') {
        param('resolution', '1080p')
        for (const k of ['duration', 'audio', 'ratio']) {
          const v = video?.data.generation?.parameters[k]
          if (v !== undefined) param(k, v)
        }
        if (!node.data.prompt)
          editor.commands.edit(node.id, video?.data.prompt || '沿用样片生成成片')
      }
    } finally {
      editor.commands.endHistory(token)
    }
  }
  function effect(id: string) {
    const item = effects.find((e) => e[0] === id)
    if (!item) return
    try {
      if (inputs.some((n) => n?.data.authoring?.videoEffectId)) throw new Error('请先断开已有特效')
      const source: CanvasNode = {
        id: crypto.randomUUID(),
        name: item[1] + ' · 视频特效',
        type: 'text',
        schemaVersion: 1,
        position: { x: node.position.x - 420, y: node.position.y - 220 },
        data: { text: item[2], prompt: '', authoring: { videoEffectId: id } },
      }
      editor.commands.insertGraph(
        {
          nodes: [source],
          edges: [
            {
              id: crypto.randomUUID(),
              source: source.id,
              target: node.id,
              order:
                Math.max(-1, ...doc.edges.filter((e) => e.target === node.id).map((e) => e.order)) +
                1,
            },
          ],
        },
        node.id,
      )
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : '特效添加失败')
    }
  }
  return (
    <div className="px-2 text-sm">
      <div className="flex flex-wrap items-center gap-1">
        <select
          aria-label="视频参考模式"
          className="h-8 rounded-control bg-field px-2"
          disabled={!writable}
          value={mode}
          onChange={(e) => choose(e.target.value as Mode)}
        >
          <option value="auto">自动参考</option>
          {(model?.supportsSeedanceDraft || mode !== 'auto') && (
            <>
              <option value="frames">首尾帧</option>
              <option value="reference">全能参考</option>
              <option value="edit">视频编辑</option>
              <option value="draft">480p 样片</option>
              <option value="final">样片转成片</option>
            </>
          )}
        </select>
        <select
          className="h-8 rounded-control bg-field px-2"
          aria-label="视频特效库"
          disabled={!writable || mode === 'final'}
          value=""
          onChange={(e) => effect(e.target.value)}
        >
          <option value="" disabled>
            视频特效
          </option>
          {effects.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <select
          aria-label="视频候选数量"
          className="h-8 rounded-control bg-field px-2"
          disabled={!writable}
          value={count}
          onChange={(e) =>
            editor.commands.setAuthoring(node.id, { videoCount: Number(e.target.value) })
          }
        >
          {Array.from({ length: 8 }, (_, i) => (
            <option key={i} value={i + 1}>
              {i + 1} 条
            </option>
          ))}
        </select>
        {count > 1 && <NodeHistoryButton nodeId={node.id} name={node.name} kind="video" />}
        {model?.supportsSeedanceDraft && node.data.result && mode === 'draft' && (
          <Button
            variant="ghost"
            className="h-8 px-2"
            disabled={!writable}
            onClick={() => {
              try {
                const target = editor.commands.add(
                  'video',
                  { x: node.position.x + (node.size?.width ?? 400) + 120, y: node.position.y },
                  node.id,
                )
                if (!target) return
                editor.commands.setAuthoring(target, { videoMode: 'final' })
                editor.commands.setParameter(target, 'resolution', '1080p')
                editor.commands.edit(target, node.data.prompt || '沿用样片生成成片')
              } catch (e) {
                setError(e instanceof Error ? e.message : '创建成片节点失败')
              }
            }}
          >
            创建成片节点
          </Button>
        )}
      </div>
      {mode === 'frames' && <p>按连线顺序分配首、尾帧，可拖动参考图调整。</p>}
      {mode === 'final' && (
        <p>仅连接 72 小时内的同渠道样片。沿用原提示词、比例、时长和声音，选择 1080p 或 4K。</p>
      )}
      {audio && <p>参考音频 · {audio.name}</p>}
      {count > 1 && <p>逐条提交并计费，可在节点历史中选择候选。离开节点会停止后续提交。</p>}
      {error && <FormError>{error}</FormError>}
    </div>
  )
}
