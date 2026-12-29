import { useStore } from 'zustand'
import { cn } from '@opengencanvas/ui/lib/utils'
import { ContextMenuItem } from '@/components/ui/beui/context-menu'
import { canvasMessages } from '@/i18n/messages/canvas'
import { canAddConnected, type NodeKind } from '../editor/document'
import { useCanvasEditor } from './context'
import { nodeRegistry } from './nodes/builtins'
import text from './add-node-icons/text.svg'
import ai from './add-node-icons/ai.svg'
import script from './add-node-icons/script.svg'
import image from './add-node-icons/image.svg'
import video from './add-node-icons/video.svg'
import director from './add-node-icons/director.svg'
import audio from './add-node-icons/audio.svg'
import timeline from './add-node-icons/timeline.svg'
import imageEditorIcon from './add-node-icons/image-editor.svg'
import vector from './add-node-icons/vector.svg'
import uploadIcon from './add-node-icons/upload.svg'
import './add-node-icons/tiles.css'

export type AddNode = (type: NodeKind, ai?: boolean, workspace?: 'vector' | 'timeline') => void

const labels = canvasMessages.addMenu
const icons = {
  text: [text, 'text-slate-300'],
  ai: [ai, 'text-violet-300'],
  script: [script, 'text-amber-300'],
  image: [image, 'text-teal-300'],
  video: [video, 'text-blue-300'],
  director: [director, 'text-orange-300'],
  audio: [audio, 'text-rose-300'],
  timeline: [timeline, 'text-blue-300'],
  imageEditor: [imageEditorIcon, 'text-teal-300'],
  vector: [vector, 'text-purple-300'],
  upload: [uploadIcon, 'text-emerald-300'],
} as const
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
    const [icon, tint] = icons[name]
    return (
      <ContextMenuItem
        textValue={label}
        disabled={!writable}
        closeOnSelect={false}
        onSelect={run}
        className="add-node-item h-8 gap-2 rounded-[var(--radius-control)] px-2 py-0 text-[13px] leading-5 font-normal whitespace-nowrap text-contrast"
      >
        <span
          aria-hidden
          className={cn(
            'add-node-icon grid size-[18px] shrink-0 place-items-center rounded-[5px]',
            tint,
          )}
        >
          <span
            className="size-3.5 mask-contain mask-center mask-no-repeat"
            style={{ maskImage: `url("${icon}")` }}
          />
        </span>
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
