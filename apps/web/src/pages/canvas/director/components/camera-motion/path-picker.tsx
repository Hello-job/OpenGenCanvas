import { Route, Waypoints } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@opengencanvas/ui/components/ui/beui/select'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@opengencanvas/ui/components/ui/beui/tooltip'
import { DIRECTOR_CAMERA_MOTION_PRESETS } from '@/pages/canvas/director/presets/camera-motion-presets'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'

export function DirectorCameraPathPicker() {
  const [chosenMoverId, setChosenMoverId] = useState<string>()
  const [chosenSubjectId, setChosenSubjectId] = useState<string>()
  const project = useDirectorDeskSessionStore((state) => state.project)
  const selectedObjectId = useDirectorDeskSessionStore((state) => state.selectedObjectId)
  const beginDrawing = useDirectorDeskSessionStore((state) => state.beginCameraPathDrawing)
  const beginCharacterDrawing = useDirectorDeskSessionStore(
    (state) => state.beginCharacterPathDrawing,
  )
  const closePicker = useDirectorDeskSessionStore((state) => state.setCameraPathPickerOpen)
  if (!project) return null
  const camera = project.objects.find(
    (object) => object.id === project.activeCameraId && object.kind === 'camera',
  )
  const characters = project.objects.filter(
    (object) => object.kind === 'character' && object.visible !== false,
  )
  const selectedCharacter = characters.find((character) => character.id === selectedObjectId)
  const moverId =
    chosenMoverId === 'camera' || characters.some((character) => character.id === chosenMoverId)
      ? chosenMoverId
      : (selectedCharacter?.id ?? 'camera')
  const movingCharacter = characters.find((character) => character.id === moverId)
  const cameraMoving = moverId === 'camera'
  const subjectId = characters.some((character) => character.id === chosenSubjectId)
    ? chosenSubjectId
    : 'fixed-focus'
  const subject = characters.find((character) => character.id === subjectId)

  return (
    <div className="space-y-5 p-4">
      <p className="text-sm leading-5 text-contrast/55 light:text-muted-foreground">
        先选择要运动的摄像机或人物，再在三维视口中连续布点或拖动绘制路径。
      </p>
      <label className="block space-y-2">
        <span className="text-contrast/72">运动对象</span>
        <Select value={moverId} onValueChange={setChosenMoverId}>
          <SelectTrigger aria-label="选择路径运动对象">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="camera">当前摄像机</SelectItem>
            {characters.map((character) => (
              <SelectItem key={character.id} value={character.id}>
                人物 · {character.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <span className="block text-sm leading-4 text-contrast/38 light:text-muted-foreground">
          {cameraMoving
            ? '绘制摄像机的运镜位置。'
            : `绘制「${movingCharacter?.name ?? '人物'}」的移动位置，当前位置会作为起点。`}
        </span>
      </label>
      {cameraMoving ? (
        <label className="block space-y-2">
          <span className="text-contrast/72">注视目标</span>
          <Select value={subjectId} onValueChange={setChosenSubjectId}>
            <SelectTrigger aria-label="选择注视目标">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="fixed-focus">固定注视点</SelectItem>
              {characters.map((character) => (
                <SelectItem key={character.id} value={character.id}>
                  {character.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span className="block text-sm leading-4 text-contrast/38 light:text-muted-foreground">
            {subject ? '生成的镜头会持续朝向该角色。' : '默认注视场景原点上方，可在完成后拖动。'}
          </span>
        </label>
      ) : null}
      <Button
        className="w-full justify-start"
        variant="outline"
        disabled={cameraMoving ? !camera : !movingCharacter}
        onClick={() => {
          if (movingCharacter) {
            beginCharacterDrawing(movingCharacter.id)
            return
          }
          beginDrawing({ focusObjectId: subject?.id })
        }}
      >
        <Waypoints className="size-3.5" />
        {cameraMoving ? '绘制运镜路径' : '绘制人物路径'}
      </Button>
      {cameraMoving ? (
        <div>
          <h3 className="mb-2 text-sm font-medium text-contrast/75">预设运镜</h3>
          <div className="grid grid-cols-2 gap-2">
            {DIRECTOR_CAMERA_MOTION_PRESETS.map((preset) => (
              <Tooltip key={preset.id}>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    disabled={!camera}
                    className="group flex min-h-20 flex-col items-start justify-between rounded-lg border border-border bg-contrast/[0.035] p-3 text-left transition hover:border-pink-400/45 hover:bg-pink-400/8 disabled:cursor-not-allowed disabled:opacity-40"
                    onClick={() => {
                      beginDrawing({
                        focusObjectId: subject?.id,
                        presetId: preset.id,
                      })
                    }}
                  >
                    <Route className="size-3.5 text-pink-300" />
                    <span className="text-sm font-medium text-contrast/80">{preset.label}</span>
                  </button>
                </TooltipTrigger>
                <TooltipContent>{preset.description}</TooltipContent>
              </Tooltip>
            ))}
          </div>
        </div>
      ) : null}
      <Button className="w-full" variant="ghost" onClick={() => closePicker(false)}>
        返回属性面板
      </Button>
    </div>
  )
}
