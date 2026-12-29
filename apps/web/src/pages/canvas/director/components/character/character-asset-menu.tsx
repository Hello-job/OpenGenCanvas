import { UserRound, UserRoundPlus, UsersRound } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@opengencanvas/ui/components/ui/beui/tooltip'
import { DirectorCharacterCrowdMenuContent } from '@/pages/canvas/director/components/character/character-crowd-menu-content'
import { BODY_TYPE_OPTIONS } from '@/pages/canvas/director/procedural-character/body-types'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'

export function DirectorCharacterAssetMenu() {
  const [menuOpen, setMenuOpen] = useState(false)
  const [crowdMenuOpen, setCrowdMenuOpen] = useState(false)
  const addCharacter = useDirectorDeskSessionStore((state) => state.addCharacter)

  const handleMenuOpenChange = (open: boolean) => {
    setMenuOpen(open)
    if (!open) setCrowdMenuOpen(false)
  }

  const handleCrowdAdded = () => {
    setCrowdMenuOpen(false)
    setMenuOpen(false)
  }

  return (
    <DropdownMenu open={menuOpen} onOpenChange={handleMenuOpenChange}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label="添加角色"
              className="size-10 rounded-[var(--radius-control)] data-[state=open]:bg-nav-active data-[state=open]:text-contrast"
            >
              <UserRoundPlus className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>添加角色</TooltipContent>
      </Tooltip>
      <DropdownMenuContent side="top" align="start" sideOffset={10} className="w-40">
        {BODY_TYPE_OPTIONS.map((option) => (
          <DropdownMenuItem
            key={option.bodyType}
            onSelect={() => addCharacter('ue4-mannequin', option.bodyType)}
          >
            <UserRound className="text-contrast/70" />
            {option.label}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSub open={crowdMenuOpen} onOpenChange={setCrowdMenuOpen}>
          <DropdownMenuSubTrigger>
            <UsersRound className="text-contrast/70" />
            <span>群众 (3x3)</span>
          </DropdownMenuSubTrigger>
          <DirectorCharacterCrowdMenuContent
            onCancel={() => setCrowdMenuOpen(false)}
            onAdded={handleCrowdAdded}
          />
        </DropdownMenuSub>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
