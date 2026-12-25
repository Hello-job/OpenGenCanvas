import { useStore } from 'zustand'
import { ImagePlus, PenTool, Sparkles } from 'lucide-react'
import { ContextMenuItem } from '@/components/ui/beui/context-menu'
import { canvasMessages } from '@/i18n/messages/canvas'
import { canAddConnected, type NodeKind } from '../editor/document'
import { useCanvasEditor } from './context'
import { nodeRegistry } from './nodes/builtins'
import text from './add-node-icons/text.svg'
import script from './add-node-icons/script.svg'
import image from './add-node-icons/image.svg'
import video from './add-node-icons/video.svg'
import director from './add-node-icons/director.svg'
import audio from './add-node-icons/audio.svg'
import timeline from './add-node-icons/timeline.svg'
import uploadIcon from './add-node-icons/upload.svg'

export type AddNode = (type: NodeKind, ai?: boolean, workspace?: 'vector' | 'timeline') => void

const labels = canvasMessages.addMenu
const icons = {
  text,
  script,
  image,
  video,
  director,
  audio,
  timeline,
  upload: uploadIcon,
  ai: Sparkles,
  imageEditor: ImagePlus,
  vector: PenTool,
}
const heading =
  'flex h-7 items-center px-2 text-xs leading-[18px] font-medium text-contrast/30 light:text-contrast/50'

export function AddNodeMenu({
  source,
  target,
  team,
  writable,
  add,
  imageEditor,
  upload,
}: {
  source?: string
  target?: string
  team: boolean
  writable: boolean
  add: AddNode
  imageEditor: () => void
  upload: () => void
}) {
  const doc = useStore(useCanvasEditor().document)
  const connected = !!(source || target)
  const canAdd = (type: NodeKind, ai = false) =>
    !(team && (ai || type === 'script' || type === 'director')) &&
    canAddConnected(doc, type, source, target, ai)

  function row(name: keyof typeof icons, label: string, run: () => void) {
    const Icon = icons[name]
    return (
      <ContextMenuItem
        textValue={label}
        disabled={!writable}
        closeOnSelect={false}
        animatedHighlight={false}
        onSelect={run}
        className="h-8 gap-2 rounded-[var(--radius-control)] px-2 py-0 text-[13px] leading-5 font-normal whitespace-nowrap text-contrast hover:bg-contrast/[0.07] focus-visible:bg-contrast/[0.07]"
      >
        {typeof Icon === 'string' ? (
          <span
            aria-hidden
            className="size-[18px] shrink-0 bg-current mask-contain mask-no-repeat"
            style={{ maskImage: `url("${Icon}")` }}
          />
        ) : (
          <Icon aria-hidden className="size-[18px] shrink-0" strokeWidth={1.5} />
        )}
        <span className="truncate">{label}</span>
      </ContextMenuItem>
    )
  }

  function node(type: Exclude<NodeKind, 'group' | 'storyboard'>) {
    return canAdd(type) && row(type, nodeRegistry.get(type).label, () => add(type))
  }

  return (
    <div role="group" aria-label={labels.title} className="flex flex-col gap-0.5">
      <h4 className={heading}>
        {source ? labels.fromSource : target ? labels.toTarget : labels.title}
      </h4>
      {node('text')}
      {canAdd('text', true) && row('ai', labels.aiText, () => add('text', true))}
      {node('script')}
      {node('image')}
      {node('video')}
      {node('director')}
      {node('audio')}
      {canAddConnected(doc, 'video', source, target, false, 'timeline') &&
        row('timeline', labels.timeline, () => add('video', false, 'timeline'))}
      {!connected && (
        <>
          {canAdd('image') && row('imageEditor', labels.imageEditor, imageEditor)}
          {canAdd('image') && row('vector', labels.vector, () => add('image', false, 'vector'))}
          <div className="px-2 py-0.5">
            <hr className="border-line" />
          </div>
          <h4 className={heading}>{labels.resources}</h4>
          {row('upload', labels.upload, upload)}
        </>
      )}
    </div>
  )
}
