import { Play } from 'lucide-react'

import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import type { DirectorSceneObject } from '@/types/director'
import { directorCharacterActions } from '@/pages/canvas/director/model-library/character-actions'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'
import { cn } from '@opengencanvas/ui/lib/utils'

export function DirectorCharacterActionTab({ character }: { character: DirectorSceneObject }) {
  const updateObject = useDirectorDeskSessionStore((state) => state.updateObject)
  const supportsActions =
    character.characterModelId === 'procedural' ||
    character.characterModelId === 'ue4-mannequin' ||
    character.characterModelId === 'xbot' ||
    character.characterModelId === 'robot-expressive'
  const actions = supportsActions
    ? directorCharacterActions
    : directorCharacterActions.filter(
        (action) => action.id === 'none' || action.id === 'wave-cycle',
      )

  return (
    <div className="space-y-3 px-4 py-4">
      <div>
        <h3 className="font-medium text-contrast">动作预设</h3>
        <p className="mt-1 text-sm leading-4 text-contrast/38 light:text-muted-foreground">
          {supportsActions
            ? '动作会立即循环预览，也可以绑定到路线的不同分段。'
            : '当前模型仅开放基础姿势和挥手动作。'}
        </p>
      </div>
      <div className="space-y-2">
        {actions.map((action) => (
          <Button
            key={action.id}
            type="button"
            variant="outline"
            className={cn(
              'h-10 w-full justify-start',
              (character.characterActionId ?? 'none') === action.id &&
                'border-selection bg-nav-active text-contrast/70',
            )}
            onClick={() => updateObject(character.id, { characterActionId: action.id })}
          >
            <Play className="size-3.5" />
            {action.label}
          </Button>
        ))}
      </div>
    </div>
  )
}
