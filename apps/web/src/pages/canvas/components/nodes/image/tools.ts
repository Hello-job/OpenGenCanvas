import { GridSplitTrigger } from './grid-split/trigger'
import {
  FileText,
  Layers,
  Maximize,
  PenTool,
  SlidersHorizontal,
  Scaling,
  Brush,
} from 'lucide-react'
import {
  AnnotateIcon,
  MultiAngleIcon,
  RedrawIcon,
  EraseIcon,
  HdIcon,
  EnhanceIcon,
  ExpandIcon,
  LightingIcon,
  CropIcon,
  CutoutIcon,
  NineGridIcon,
  LayerSeparateIcon,
  SpeechEmotionIcon,
  ImagePresetIcon,
} from './tool-icons'
import { lazy } from 'react'
import type { ToolWorkspaceDefinition } from '@/pages/canvas/components/tools/workspace-context'
import type { ToolDefinition } from '@/pages/canvas/editor/tool-registry'

export const imageTools: readonly ToolDefinition[] = [
  {
    id: 'canvas.add-image-editor',
    label: '添加图片编辑器',
    placements: ['canvas'],
    mutates: true,
    run: ({ editor, point }) => {
      editor.commands.addImageEditor(point)
    },
  },
  {
    id: 'image.preview',
    label: '预览',
    placements: ['node'],
    nodeTypes: ['image'],
    mutates: false,
    disabled: ({ editor, nodeId, openWorkspace }) =>
      !openWorkspace || !editor.read().nodes.find((node) => node.id === nodeId)?.data.result,
    run: ({ nodeId, openWorkspace }) => {
      if (nodeId) openWorkspace?.('image.preview', nodeId)
    },
  },
  {
    id: 'image.crop',
    label: '裁剪',
    placements: ['node'],
    nodeTypes: ['image'],
    mutates: true,
    disabled: ({ editor, nodeId, openWorkspace }) =>
      !openWorkspace ||
      !editor.read().nodes.find((n) => n.id === nodeId)?.data.result ||
      !!editor.read().nodes.find((n) => n.id === nodeId)?.data.layerComposition,
    run: ({ nodeId, openWorkspace }) => {
      if (nodeId) openWorkspace?.('image.crop', nodeId)
    },
  },
  {
    id: 'image.repaint',
    label: '重绘',
    placements: ['node'],
    nodeTypes: ['image'],
    mutates: true,
    disabled: ({ editor, nodeId, openWorkspace }) =>
      !openWorkspace ||
      !editor.read().nodes.find((n) => n.id === nodeId)?.data.result ||
      !!editor.read().nodes.find((n) => n.id === nodeId)?.data.layerComposition,
    run: ({ nodeId, openWorkspace }) => {
      if (nodeId) openWorkspace?.('image.repaint', nodeId)
    },
  },
  ...(
    [
      'reverse',
      'studio',
      'panorama',
      'portrait',
      'emotion',
      'sheets',
      'erase',
      'annotation',
      'enhance',
      'expand',
      'cutout',
      'layers',
      'grid-split',
      'lighting',
      'multi-angle',
    ] as const
  ).map((kind): ToolDefinition => ({
    id: `image.${kind}`,
    label: {
      reverse: '反推提示词',
      studio: '图片编辑器',
      panorama: '720° 全景',
      portrait: '人像质感调节',
      emotion: '表情调整',
      sheets: '九宫格与设定图',
      erase: '擦除',
      annotation: '标注',
      enhance: '增强',
      expand: '扩图',
      cutout: '抠图',
      layers: '图层分离',
      'grid-split': '宫格切分',
      lighting: '打光',
      'multi-angle': '多角度',
    }[kind],
    placements: ['node'],
    nodeTypes: ['image'],
    mutates: true,
    disabled: ({ editor, nodeId, openWorkspace }) =>
      !openWorkspace ||
      !editor.read().nodes.find((node) => node.id === nodeId)?.data.result ||
      (kind !== 'layers' &&
        !!editor.read().nodes.find((n) => n.id === nodeId)?.data.layerComposition),
    run: ({ nodeId, openWorkspace }) => {
      if (nodeId) openWorkspace?.(`image.${kind}`, nodeId)
    },
  })),
  {
    id: 'image.download',
    label: '下载',
    placements: ['node'],
    nodeTypes: ['image'],
    mutates: false,
    disabled: ({ editor, nodeId }) =>
      !editor.read().nodes.find((n) => n.id === nodeId)?.data.result ||
      !!editor.read().nodes.find((n) => n.id === nodeId)?.data.layerComposition,
    run: ({ editor, nodeId, download }) => {
      const node = editor.read().nodes.find((n) => n.id === nodeId)
      if (node?.type === 'image' && node.data.result) download(`${node.data.result.url}?download=1`)
    },
  },
]

export const imageWorkspaces: readonly ToolWorkspaceDefinition[] = [
  {
    id: 'image.vector',
    label: 'SVG 矢量编辑器',
    Icon: PenTool,
    Component: lazy(() => import('../production/vector')),
  },
  {
    id: 'image.grade',
    label: '图片调色与尺寸',
    Icon: SlidersHorizontal,
    Component: lazy(() => import('../production/raster').then((m) => ({ default: m.Grade }))),
  },
  {
    id: 'image.upscale',
    label: '超分辨率',
    Icon: Scaling,
    Component: lazy(() => import('../production/raster').then((m) => ({ default: m.Upscale }))),
  },
  {
    id: 'image.makeup',
    label: '妆容迁移',
    Icon: Brush,
    Component: lazy(() => import('../production/remix').then((m) => ({ default: m.Makeup }))),
  },

  {
    id: 'image.reverse',
    label: '反推提示词',
    Icon: FileText,
    Component: lazy(() => import('./recipes/reverse')),
  },
  {
    id: 'image.studio',
    label: '图片编辑器',
    Icon: Layers,
    Component: lazy(() => import('./studio/workspace')),
  },
  {
    id: 'image.panorama',
    label: '720° 全景',
    Icon: MultiAngleIcon,
    readOnly: true,
    Component: lazy(() => import('./panorama/workspace')),
  },
  {
    id: 'image.portrait',
    label: '人像质感调节',
    Icon: EnhanceIcon,
    Component: lazy(() =>
      import('./recipes/workspace').then((m) => ({ default: m.PortraitWorkspace })),
    ),
  },
  {
    id: 'image.emotion',
    label: '表情调整',
    Icon: SpeechEmotionIcon,
    Component: lazy(() => import('./emotion/workspace')),
  },
  {
    id: 'image.sheets',
    label: '九宫格与设定图',
    Icon: ImagePresetIcon,
    Component: lazy(() =>
      import('./recipes/workspace').then((m) => ({ default: m.SheetsWorkspace })),
    ),
  },
  {
    id: 'image.layers',
    label: '图层分离',
    Icon: LayerSeparateIcon,
    Component: lazy(() => import('./layers/workspace')),
  },
  {
    id: 'image.expand',
    label: '扩图',
    Icon: ExpandIcon,
    Component: lazy(() => import('./expand/workspace')),
  },
  {
    id: 'image.cutout',
    label: '抠图',
    Icon: CutoutIcon,
    Component: lazy(() => import('./cutout/workspace')),
  },
  {
    id: 'image.enhance',
    label: '增强',
    Icon: HdIcon,
    Component: lazy(() => import('./enhance/workspace')),
  },
  {
    id: 'image.lighting',
    label: '打光',
    Icon: LightingIcon,
    Component: lazy(() => import('./lighting/workspace')),
  },
  {
    id: 'image.multi-angle',
    label: '多角度',
    Icon: MultiAngleIcon,
    Component: lazy(() => import('./multi-angle/workspace')),
  },
  {
    id: 'image.grid-split',
    Trigger: GridSplitTrigger,
    label: '宫格切分',
    Icon: NineGridIcon,
    Component: lazy(() => import('./grid-split/workspace')),
  },
  {
    id: 'image.preview',
    label: '预览',
    Icon: Maximize,
    readOnly: true,
    Component: lazy(() => import('./preview/workspace')),
  },
  {
    id: 'image.erase',
    label: '擦除',
    Icon: EraseIcon,
    Component: lazy(() => import('./erase/workspace')),
  },
  {
    id: 'image.annotation',
    label: '标注',
    Icon: AnnotateIcon,
    Component: lazy(() => import('./annotation/workspace')),
  },
  {
    id: 'image.repaint',
    label: '重绘',
    Icon: RedrawIcon,
    Component: lazy(() => import('./repaint/workspace')),
  },
  {
    id: 'image.crop',
    label: '裁剪',
    Icon: CropIcon,
    Component: lazy(() => import('./crop/workspace')),
  },
]
