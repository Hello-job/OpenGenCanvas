import {
  Armchair,
  Box,
  Circle,
  Cylinder,
  LampFloor,
  Package,
  Shapes,
  Sofa,
  Table2,
  type LucideIcon,
} from 'lucide-react'

import { Button } from '@openmera/ui/components/ui/beui/button/base'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@openmera/ui/components/ui/beui/tooltip'
import { directorPropModels } from '@/pages/canvas/director/model-library/prop-models'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'

const propIcons: Record<(typeof directorPropModels)[number]['id'], LucideIcon> = {
  cube: Box,
  sphere: Circle,
  cylinder: Cylinder,
  chair: Armchair,
  table: Table2,
  sofa: Sofa,
  crate: Package,
  'floor-lamp': LampFloor,
}

export function DirectorPropAssetMenu() {
  const addProp = useDirectorDeskSessionStore((state) => state.addProp)

  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label="添加道具"
              className="size-10 rounded-[var(--radius-control)] data-[state=open]:bg-nav-active data-[state=open]:text-contrast"
            >
              <Shapes className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>添加道具</TooltipContent>
      </Tooltip>
      <DropdownMenuContent side="top" align="start" sideOffset={10} className="w-44">
        {directorPropModels.map((model) => {
          const Icon = propIcons[model.id]
          return (
            <DropdownMenuItem
              key={model.id}
              aria-label={`添加${model.label}`}
              onSelect={() => addProp(model.id)}
            >
              <Icon className="text-amber-300" />
              <span>{model.label}</span>
            </DropdownMenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
