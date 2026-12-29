import { Link } from '@tanstack/react-router'
import {
  AudioLines,
  Bot,
  Check,
  ChevronDown,
  Clapperboard,
  Image,
  Music,
  ScanFace,
  Video,
} from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { creationModes, type CreationMode } from '@/lib/workbench/modes'
import { workbenchMediaMessages } from '@/i18n/messages/workbench-media'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
const modeOptions = {
  agent: ['Agent 模式', Bot],
  image: ['图片生成', Image],
  video: ['视频生成', Video],
  digitalHuman: ['数字人', ScanFace],
  music: ['音乐生成', Music],
  audio: ['音频生成', AudioLines],
} as const

export function CreationModePicker({
  mode,
  scopeId,
  personal,
  locked,
  onChange,
}: {
  mode: CreationMode
  scopeId: string
  personal: boolean
  locked: boolean
  onChange: (mode: CreationMode) => void
}) {
  const [label, Icon] = modeOptions[mode]
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={workbenchMediaMessages.creationType + '：' + label}
          disabled={locked}
          className="shrink-0 gap-1 rounded-lg px-2 text-foreground"
        >
          <Icon className="size-3.5" />
          {label}
          <ChevronDown className="size-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent aria-label={workbenchMediaMessages.creationType}>
        {creationModes
          .filter((key) => key !== 'agent' || personal)
          .map((key) => {
            const [title, Glyph] = modeOptions[key]
            return (
              <DropdownMenuItem key={key} onSelect={() => onChange(key)}>
                <Glyph className="size-3.5" />
                {title}
                {key === mode && <Check className="ml-auto size-3.5" />}
              </DropdownMenuItem>
            )
          })}
        <DropdownMenuItem asChild>
          <Link
            to="/tools/video-generator"
            search={{ scopeId, workflow: 'remake', remakeMode: 'motion' }}
          >
            <Clapperboard className="size-3.5" />
            {workbenchMediaMessages.motionImitation}
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
