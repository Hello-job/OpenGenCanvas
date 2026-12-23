import { dedicatedImageTools, imageShortcuts, videoWorkflows } from './tool-catalog'
import { productTools } from './product-set/tools'
import { productExamples, shotExampleCovers } from './product-set/examples'
import { selectableShots } from './product-set/options'
import {
  avatarImage,
  avatarPortraits,
  coverSlot,
  imageGenerationExamples,
  shortcutComparisons,
  smartEditExamples,
} from './tool-media'
import { makeoverPresets, posterPresets, presetImage, remakePresets } from './image-presets'
import { videoExamples, videoExampleFile } from './video-examples'

export type ToolMediaSlot = {
  key: string
  tool: string
  label: string
  fallback: string
  kind: 'image' | 'video'
}

function cover(tool: string, fallback: string): ToolMediaSlot {
  return { key: coverSlot(fallback), tool, label: '卡片封面', fallback, kind: 'image' }
}

export const coverSlots = [
  cover('图片生成', '/tool-covers/image-generate.webp'),
  cover('视频生成', '/tool-covers/video-generate.webp'),
  cover('数字人', '/tool-covers/digital-human.webp'),
  cover('智能编辑', '/tool-covers/smart-edit.webp'),
  ...dedicatedImageTools.map((tool) => cover(tool.name, `/tool-covers/${tool.id}.webp`)),
  ...productTools.map((tool) => cover(tool.name, `/tool-covers/${tool.id}.webp`)),
  ...imageShortcuts.map((tool) => cover(tool.name, tool.cover)),
  ...videoWorkflows.map((tool) => cover(tool.name, tool.cover)),
]

function image(key: string, tool: string, label: string, fallback: string): ToolMediaSlot {
  return { key: `example.${key}`, tool, label, fallback, kind: 'image' }
}

export const exampleSlots: ToolMediaSlot[] = [
  ...imageGenerationExamples.map((item) =>
    image(`image-generator.${item.id}`, '图片生成', item.name, item.cover),
  ),
  ...videoExamples.flatMap((item): ToolMediaSlot[] => [
    image(`video-generator.${item.id}.poster`, '视频生成与复刻', `${item.name}预览图`, item.cover),
    {
      key: `example.video-generator.${item.id}.video`,
      tool: '视频生成与复刻',
      label: item.name,
      fallback: videoExampleFile(item),
      kind: 'video',
    },
  ]),
  ...avatarPortraits.map((p) =>
    image(`digital-human.${p.cover}`, '数字人', p.name, avatarImage(p.cover)),
  ),
  ...smartEditExamples.map((item): ToolMediaSlot =>
    item.kind === 'video'
      ? {
          key: `example.smart-edit.${item.id}.video`,
          tool: '智能编辑',
          label: item.name,
          fallback: item.url,
          kind: 'video',
        }
      : image(`smart-edit.${item.id}`, '智能编辑', item.name, item.url),
  ),
  ...imageShortcuts
    .filter((tool) => tool.id !== 'studio')
    .flatMap((tool) => {
      const prefix = `shortcut.${tool.id}`
      const comparison = shortcutComparisons[tool.id]
      return [
        image(`${prefix}.source`, tool.name, '使用示例素材', tool.example),
        comparison && tool.id !== 'enhance'
          ? image(`${prefix}.result`, tool.name, '处理后示例', comparison)
          : image(`${prefix}.preview`, tool.name, '工作区预览图', tool.cover),
      ]
    }),
  image('video-retake.preview', '视频局部重拍', '工作区预览图', '/tool-covers/video-retake.webp'),
  ...dedicatedImageTools
    .filter((tool) => tool.id === 'image-translate' || tool.id === 'image-resize')
    .map((tool) => image(`${tool.id}.preview`, tool.name, '工作区预览图', tool.cover)),
  ...remakePresets.map((p) => image(`image-remake.${p.id}`, '图片复刻', p.name, presetImage(p))),
  ...makeoverPresets.map((p) =>
    image(`image-makeover.${p.id}`, '妆造焕新', p.name, presetImage(p)),
  ),
  ...posterPresets.map((p) =>
    image(`product-set.poster.${p.id}`, '商品套图', p.name, presetImage(p)),
  ),
  ...selectableShots.map(([id, label]) =>
    image(`product-set.shot.${id}`, '商品套图', label, shotExampleCovers[id]),
  ),
  ...productTools.flatMap((tool) =>
    productExamples[tool.id].flatMap((item) => [
      ...item.inputs.map((file, index) =>
        image(`${item.id}.input-${index + 1}`, tool.name, `${item.name} · ${file.label}`, file.src),
      ),
      ...item.outputs.map((file, index) =>
        image(
          `${item.id}.output-${index + 1}`,
          tool.name,
          `${item.name} · ${file.label}`,
          file.src,
        ),
      ),
    ]),
  ),
]
