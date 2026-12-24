import { VideoOptions } from './video-options'
import { CinemaToolbar } from '@/pages/canvas/components/cinema-kit/toolbar'
import { MediaGenerateButton } from '@/pages/canvas/components/media-generate-button'
import { useCanvasEditor } from '@/pages/canvas/components/context'
import { PromptEditorFrame } from '@/pages/canvas/components/prompt-editor-frame'
import { PromptInput } from '@/pages/canvas/components/prompt-input'
import { ModelControls } from '@/pages/canvas/components/model-controls'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { IconButton } from '@openmera/ui/components/ui/button'
import { FormError } from '@openmera/ui/components/ui/form-error'
import { canvasMessages } from '@/i18n/messages/canvas'

export function VideoEditor({ node }: { node: CanvasNode }) {
  const editor = useCanvasEditor()
  const [copiedPrompt, setCopiedPrompt] = useState<string>()
  const [copyError, setCopyError] = useState(false)
  const prompt = node.data.prompt
  const copied = copiedPrompt === prompt
  async function copy() {
    setCopyError(false)
    try {
      await navigator.clipboard.writeText(prompt)
      setCopiedPrompt(prompt)
    } catch {
      setCopyError(true)
    }
  }
  return (
    <PromptEditorFrame
      label="视频节点编辑器"
      toolbar={<CinemaToolbar key={node.id} node={node} />}
      responsive
    >
      {(expanded, windowAction, cinemaAction) => (
        <>
          <VideoOptions node={node} />
          <PromptInput
            node={node}
            expanded={expanded}
            toolsOpen={!cinemaAction}
            placeholder="描述视频内容与镜头运动…"
            referenceActions={
              <>
                {cinemaAction}
                <IconButton
                  className="size-8 text-soft"
                  aria-label={copied ? canvasMessages.promptCopied : canvasMessages.copyPrompt}
                  disabled={!prompt.trim()}
                  onClick={() => void copy()}
                >
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                </IconButton>
                {windowAction}
              </>
            }
          />
          {copyError && <FormError>{canvasMessages.copyPromptFailed}</FormError>}
          <ModelControls modelKind="video" node={node} store={editor} expanded={expanded}>
            <MediaGenerateButton nodeId={node.id} />
          </ModelControls>
        </>
      )}
    </PromptEditorFrame>
  )
}
