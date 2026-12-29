import { Link } from '@tanstack/react-router'
import { ChevronRight } from 'lucide-react'
import type { CreativeSkill } from '@opengencanvas/client/types/agent'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { cn } from '@opengencanvas/ui/lib/utils'
import { workbenchMediaMessages as messages } from '@/i18n/messages/workbench-media'

// Reserve room for the full skill catalog at every width.
const visibility = [
  '',
  '@max-[336px]:hidden',
  '@max-[500px]:hidden',
  '@max-[660px]:hidden',
  '@max-[820px]:hidden',
  '@max-[960px]:hidden',
]

export function CreationShortcuts({
  skills,
  scopeId,
  busy,
  onSkill,
}: {
  skills: CreativeSkill[]
  scopeId?: string
  busy: boolean
  onSkill: (skill: CreativeSkill) => void
}) {
  const suggestions = skills
    .filter((s) => s.featured)
    .concat(skills.filter((s) => !s.featured))
    .slice(0, visibility.length)
  return (
    <div
      className="mx-auto mt-3 flex max-w-[1010px] items-center justify-center gap-2"
      role="group"
      aria-label={messages.quickSkills}
    >
      {suggestions.map((skill, index) => (
        <Button
          size="sm"
          variant="secondary"
          key={skill.id}
          disabled={busy}
          className={cn(
            'max-w-44 min-w-0 gap-1 rounded-full bg-card px-2 text-soft hover:bg-field hover:text-foreground @min-[1010px]:px-3',
            visibility[index],
          )}
          onClick={() => onSkill(skill)}
        >
          <span aria-hidden className="text-placeholder">
            /
          </span>
          <span className="truncate">{skill.name}</span>
        </Button>
      ))}
      <Link
        to="/explore"
        search={{ scopeId }}
        className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-line bg-card px-2 text-soft hover:bg-field hover:text-foreground @min-[1010px]:px-3"
      >
        {messages.moreSkills}
        <ChevronRight className="size-3.5" aria-hidden />
      </Link>
    </div>
  )
}
