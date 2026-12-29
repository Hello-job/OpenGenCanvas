import { Blocks, Clapperboard, PersonStanding, ScanFace, WandSparkles } from 'lucide-react'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

const skills = [
  { label: '3D搭景', icon: Blocks },
  { label: '3D预演', icon: Clapperboard },
  { label: '角色姿势', icon: PersonStanding },
  { label: '角色动作', icon: ScanFace },
]
export function directorSkillPrefix(prompt: string) {
  return skills.find(({ label }) => prompt.startsWith(label + '：'))?.label ?? ''
}
export function DirectorSceneSkills({
  disabled,
  selected,
  onChoose,
  open,
  onOpenChange,
  focusInput,
  container,
}: {
  disabled: boolean
  selected: string
  onChoose: (skill: string) => void
  open: boolean
  onOpenChange: (open: boolean) => void
  focusInput: () => void
  container?: HTMLElement | null
}) {
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <IconButton aria-label="技能" disabled={disabled} className="size-8">
          <WandSparkles />
        </IconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        container={container}
        side="top"
        align="start"
        aria-label="导演技能"
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          focusInput()
        }}
      >
        <DropdownMenuLabel>3D导演</DropdownMenuLabel>
        {skills.map(({ label, icon: Icon }) => (
          <DropdownMenuItem key={label} onSelect={() => onChoose(selected === label ? '' : label)}>
            <Icon />
            {label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
