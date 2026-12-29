import { useCanvasNodeWritable, useCanvasEditor } from '@/pages/canvas/components/context'
import { useRef } from 'react'
import { Checkbox } from '@opengencanvas/ui/components/ui/beui/checkbox'
import { canvasMessages } from '@/i18n/messages/canvas'
import { useImageWorkspaceFit } from '@/pages/canvas/hooks/use-image-workspace-fit'
import { PromptEditorFrame } from '@/pages/canvas/components/prompt-editor-frame'
import { PromptInput } from '@/pages/canvas/components/prompt-input'
import { ModelControls } from '@/pages/canvas/components/model-controls'
import { MediaGenerateButton } from '@/pages/canvas/components/media-generate-button'
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
} from '@opengencanvas/ui/components/ui/beui/select'
import { useCanvasModels } from '@/pages/canvas/hooks/use-canvas-data'
import { VoiceLibrary } from './voice-library'
import type { CanvasNode } from '@/pages/canvas/editor/document'

export function AudioEditor({ node }: { node: CanvasNode }) {
  const editor = useCanvasEditor()
  const panelRef = useRef<HTMLElement>(null)
  useImageWorkspaceFit(node.id, panelRef)
  const writable = useCanvasNodeWritable(node.id)
  const mode = node.data.audio?.mode ?? 'tts'
  const { catalog } = useCanvasModels(editor)
  const model = catalog.find((m) => m.id === node.data.generation?.modelId)
  return (
    <PromptEditorFrame ref={panelRef} responsive label="音频节点编辑器">
      {(expanded) => (
        <>
          <Select
            value={mode}
            disabled={!writable}
            onValueChange={(value) => {
              if (value === 'tts' || value === 'music' || value === 'soundEffect')
                editor.commands.setAudioMode(node.id, value)
            }}
          >
            <SelectTrigger aria-label="音频模式" className="h-8 w-28 border-0 bg-transparent">
              {{ tts: '语音', music: '音乐', soundEffect: '音效' }[mode]}
            </SelectTrigger>
            <SelectContent>
              {(
                [
                  ['tts', '语音'],
                  ['music', '音乐'],
                  ['soundEffect', '音效'],
                ] as const
              ).map(([value, label]) => (
                <SelectItem key={value} value={value} label={label}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {mode === 'music' && model?.fields.some((f) => f.key === 'custom') && (
            <Checkbox
              label={canvasMessages.promptControls.customLyrics}
              disabled={!writable}
              checked={node.data.generation?.parameters.custom === true}
              onCheckedChange={(checked) =>
                editor.commands.setParameter(node.id, 'custom', checked)
              }
              className="gap-2 text-sm text-soft"
            />
          )}
          <PromptInput
            node={node}
            expanded={expanded}
            placeholder={
              {
                tts: '输入要朗读的文本…',
                music: node.data.generation?.parameters.custom
                  ? '填写自定义歌词…'
                  : '描述音乐风格与氛围…',
                soundEffect: '描述声音与环境…',
              }[mode]
            }
          />
          <ModelControls modelKind="audio" node={node} store={editor} expanded={expanded}>
            {mode === 'tts' && model?.supportsVoiceLibrary && (
              <VoiceLibrary key={model.id} node={node} model={model} />
            )}
            <MediaGenerateButton nodeId={node.id} />
          </ModelControls>
        </>
      )}
    </PromptEditorFrame>
  )
}
