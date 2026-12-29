import { DirectorTransformFields } from '@/pages/canvas/director/components/scene/transform-fields'
import { Copy, Trash2 } from 'lucide-react'

import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Input } from '@opengencanvas/ui/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@opengencanvas/ui/components/ui/beui/select'
import type {
  DirectorCharacterBodyType,
  DirectorCharacterModelId,
  DirectorSceneObject,
} from '@/types/director'
import { directorSelectableCharacterModels } from '@/pages/canvas/director/model-library/character-models'
import { BODY_TYPE_OPTIONS } from '@/pages/canvas/director/procedural-character/body-types'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'
import { DEFAULT_DIRECTOR_CHARACTER_COLOR } from '@/pages/canvas/director/utils/character-colors'

export function DirectorCharacterPropertiesTab({ character }: { character: DirectorSceneObject }) {
  const updateObject = useDirectorDeskSessionStore((state) => state.updateObject)
  const duplicateObject = useDirectorDeskSessionStore((state) => state.duplicateObject)
  const removeObject = useDirectorDeskSessionStore((state) => state.removeObject)
  return (
    <div className="space-y-4 px-4 py-4">
      <div className="flex gap-2">
        <Input
          aria-label="角色名称"
          value={character.name}
          onChange={(event) => updateObject(character.id, { name: event.currentTarget.value })}
        />
        <Button
          type="button"
          size="icon"
          variant="ghost"
          aria-label="复制角色"
          onClick={() => duplicateObject(character.id)}
        >
          <Copy className="size-3.5" />
        </Button>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="text-rose-300"
          aria-label="删除角色"
          onClick={() => removeObject(character.id)}
        >
          <Trash2 className="size-3.5" />
        </Button>
      </div>
      <label className="block space-y-2">
        <span>人物模型</span>
        <Select
          value={character.characterModelId ?? 'ue4-mannequin'}
          onValueChange={(modelId) =>
            updateObject(character.id, {
              characterModelId: modelId as DirectorCharacterModelId,
              characterActionId: 'none',
              characterPoseId: 'standing',
              characterPoseControls: {},
            })
          }
        >
          <SelectTrigger aria-label="人物模型">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {directorSelectableCharacterModels.map((model) => (
              <SelectItem key={model.id} value={model.id}>
                {model.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </label>
      {character.characterModelId === 'procedural' ||
      character.characterModelId === 'ue4-mannequin' ? (
        <label className="block space-y-2">
          <span>人物体型</span>
          <Select
            value={character.characterBodyType ?? 'mannequin'}
            onValueChange={(bodyType) =>
              updateObject(character.id, {
                characterBodyType: bodyType as DirectorCharacterBodyType,
              })
            }
          >
            <SelectTrigger aria-label="人物体型">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {BODY_TYPE_OPTIONS.map((option) => (
                <SelectItem key={option.bodyType} value={option.bodyType}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
      ) : null}
      <label className="block space-y-2">
        <span>人物颜色</span>
        <div className="flex gap-2">
          <Input
            type="color"
            aria-label="人物颜色"
            className="w-10 p-1"
            value={character.color ?? DEFAULT_DIRECTOR_CHARACTER_COLOR}
            onChange={(event) => updateObject(character.id, { color: event.currentTarget.value })}
          />
          <Input
            aria-label="人物颜色代码"
            value={character.color ?? DEFAULT_DIRECTOR_CHARACTER_COLOR}
            onChange={(event) => updateObject(character.id, { color: event.currentTarget.value })}
          />
        </div>
      </label>
      <DirectorTransformFields object={character} />
    </div>
  )
}
