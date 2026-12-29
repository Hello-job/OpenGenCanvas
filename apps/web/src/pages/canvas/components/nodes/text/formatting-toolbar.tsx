import { useEditorState, type Editor } from '@tiptap/react'
import {
  Bold,
  Copy,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  List,
  ListOrdered,
  Minus,
  Pilcrow,
} from 'lucide-react'
import { IconButton } from '@opengencanvas/ui/components/ui/button'

const headings = [Heading1, Heading2, Heading3]
const levels = [1, 2, 3] as const
const divider = <span aria-hidden className="mx-1 h-4 w-px bg-line" />

export function TextFormattingToolbar({
  editor,
  writable,
  onCopy,
}: {
  editor: Editor
  writable: boolean
  onCopy: () => Promise<void>
}) {
  const state = useEditorState({
    editor,
    selector: ({ editor }) => ({
      headings: levels.map((level) => editor.isActive('heading', { level })),
      paragraph: editor.isActive('paragraph'),
      bold: editor.isActive('bold'),
      italic: editor.isActive('italic'),
      bullets: editor.isActive('bulletList'),
      numbers: editor.isActive('orderedList'),
    }),
  })
  const format = (label: string, icon: React.ReactNode, run: () => boolean, pressed?: boolean) => (
    <IconButton aria-label={label} aria-pressed={pressed} disabled={!writable} onClick={run}>
      {icon}
    </IconButton>
  )
  const chain = () => editor.chain().focus()
  return (
    <div className="flex justify-center px-3 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
      <div
        role="group"
        aria-label="文本格式"
        className="flex max-w-full flex-wrap items-center justify-center gap-0.5 rounded-[var(--radius-navigation)] border border-line bg-surface p-1 shadow-panel [&_button[aria-pressed=true]]:bg-nav-active"
      >
        <IconButton aria-label="复制正文" onClick={() => void onCopy()}>
          <Copy />
        </IconButton>
        {divider}
        {levels.map((level, index) => {
          const Icon = headings[index]
          return (
            <IconButton
              key={level}
              aria-label={`标题 ${level}`}
              aria-pressed={state.headings[index]}
              disabled={!writable}
              onClick={() => chain().toggleHeading({ level }).run()}
            >
              <Icon />
            </IconButton>
          )
        })}
        {format('段落', <Pilcrow />, () => chain().setParagraph().run(), state.paragraph)}
        {divider}
        {format('加粗', <Bold />, () => chain().toggleBold().run(), state.bold)}
        {format('斜体', <Italic />, () => chain().toggleItalic().run(), state.italic)}
        {divider}
        {format('项目列表', <List />, () => chain().toggleBulletList().run(), state.bullets)}
        {format(
          '编号列表',
          <ListOrdered />,
          () => chain().toggleOrderedList().run(),
          state.numbers,
        )}
        {divider}
        {format('分隔线', <Minus />, () => chain().setHorizontalRule().run())}
      </div>
    </div>
  )
}
