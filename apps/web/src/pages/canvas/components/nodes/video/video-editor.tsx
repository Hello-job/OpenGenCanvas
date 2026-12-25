import { useStore } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import { videoInputs } from '../../../editor/video/reference-mode'
import { videoGenerationCount } from '../../../editor/video/generation-count'
import { VideoModePicker, VideoModeStatus, VideoCountControl } from './video-options'
import { CinemaToolbar } from '@/pages/canvas/components/cinema-kit/toolbar'
import { MediaGenerateButton } from '@/pages/canvas/components/media-generate-button'
import { useCanvasEditor } from '@/pages/canvas/components/context'
import { PromptEditorFrame } from '@/pages/canvas/components/prompt-editor-frame'
import { PromptInput } from '@/pages/canvas/components/prompt-input'
import { ModelControls } from '@/pages/canvas/components/model-controls'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import { canvasMessages } from '@/i18n/messages/canvas'

export function VideoEditor({ node }: { node: CanvasNode }) {
  const editor = useCanvasEditor()
  const inputs = useStore(
    editor.document,
    useShallow((doc) => videoInputs(doc, node.id)),
  )
  return (
    <PromptEditorFrame
      label="视频节点编辑器"
      toolbar={<CinemaToolbar key={node.id} node={node} />}
      video
      responsive
    >
      {(expanded, windowAction, cinemaAction, showTools) => (
        <>
          <PromptInput
            node={node}
            expanded={expanded}
            toolsOpen={showTools}
            beforeReferences={<VideoModeStatus node={node} inputs={inputs} />}
            placeholder={canvasMessages.videoPrompt.placeholder}
            referenceActions={
              <>
                {cinemaAction}
                {windowAction}
              </>
            }
          />
          <ModelControls
            modelKind="video"
            node={node}
            store={editor}
            expanded={expanded}
            modeControl={<VideoModePicker node={node} inputs={inputs} />}
            parameterSummarySuffix={canvasMessages.videoPrompt.countSummary(
              videoGenerationCount(node.data.authoring?.videoCount),
            )}
            parameterControls={<VideoCountControl node={node} />}
          >
            <MediaGenerateButton nodeId={node.id} video />
          </ModelControls>
        </>
      )}
    </PromptEditorFrame>
  )
}
