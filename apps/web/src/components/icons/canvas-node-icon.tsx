import { Square, type LucideProps } from 'lucide-react'
import {
  ImageIcon,
  VideoIcon,
  TextIcon,
  ScriptIcon,
  AudioIcon,
  StageIcon,
  GroupIcon,
  StoryboardIcon,
} from '@opengencanvas/ui/components/icons/product-icons'

const nodeIcons: Record<string, typeof ImageIcon> = {
  image: ImageIcon,
  video: VideoIcon,
  text: TextIcon,
  script: ScriptIcon,
  audio: AudioIcon,
  director: StageIcon,
  group: GroupIcon,
  storyboard: StoryboardIcon,
}

export function CanvasNodeIcon({ kind, ...props }: LucideProps & { kind: string }) {
  const Icon = nodeIcons[kind] ?? Square
  return <Icon {...props} />
}

export function CanvasReadIcon(props: LucideProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <rect x="1" y="9" width="6" height="6" rx="1.5" />
      <rect x="17" y="2" width="6" height="6" rx="1.5" />
      <rect x="17" y="16" width="6" height="6" rx="1.5" />
      <path d="M7 12h3a2 2 0 0 0 2-2V7a2 2 0 0 1 2-2h3M10 12a2 2 0 0 1 2 2v3a2 2 0 0 0 2 2h3" />
    </svg>
  )
}
