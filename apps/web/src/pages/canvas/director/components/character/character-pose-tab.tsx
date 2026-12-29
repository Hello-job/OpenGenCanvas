import { MousePointer2, RotateCcw } from 'lucide-react'

import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Slider } from '@/pages/canvas/director/components/slider'
import type { DirectorCharacterPoseId, DirectorSceneObject } from '@/types/director'
import { directorCharacterPoses } from '@/pages/canvas/director/model-library/character-models'
import { getDirectorCharacterPose } from '@/pages/canvas/director/presets/pose-presets'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'
import { cn } from '@opengencanvas/ui/lib/utils'

const poseControlGroups = [
  {
    title: '身体',
    controls: [
      { key: 'body.pitch', label: '前倾' },
      { key: 'body.yaw', label: '转身' },
      { key: 'body.roll', label: '侧倾' },
    ],
  },
  {
    title: '躯干与头部',
    controls: [
      { key: 'torso.pitch', label: '躯干前倾' },
      { key: 'torso.yaw', label: '躯干扭转' },
      { key: 'torso.roll', label: '躯干侧倾' },
      { key: 'head.pitch', label: '点头' },
      { key: 'head.yaw', label: '转头' },
      { key: 'head.roll', label: '头部侧倾' },
    ],
  },
  {
    title: '手臂',
    controls: [
      { key: 'leftShoulder.pitch', label: '左臂前后' },
      { key: 'leftShoulder.spread', label: '左臂展开' },
      { key: 'leftShoulder.twist', label: '左臂扭转' },
      { key: 'leftElbow.bend', label: '左肘弯曲', min: 0, max: 120 },
      { key: 'rightShoulder.pitch', label: '右臂前后' },
      { key: 'rightShoulder.spread', label: '右臂展开' },
      { key: 'rightShoulder.twist', label: '右臂扭转' },
      { key: 'rightElbow.bend', label: '右肘弯曲', min: 0, max: 120 },
    ],
  },
  {
    title: '腿部',
    controls: [
      { key: 'leftHip.pitch', label: '左腿前后' },
      { key: 'leftHip.spread', label: '左腿展开' },
      { key: 'leftHip.twist', label: '左腿扭转' },
      { key: 'leftKnee.bend', label: '左膝弯曲', min: 0, max: 120 },
      { key: 'rightHip.pitch', label: '右腿前后' },
      { key: 'rightHip.spread', label: '右腿展开' },
      { key: 'rightHip.twist', label: '右腿扭转' },
      { key: 'rightKnee.bend', label: '右膝弯曲', min: 0, max: 120 },
    ],
  },
] as const

export function DirectorCharacterPoseTab({ character }: { character: DirectorSceneObject }) {
  const updateObject = useDirectorDeskSessionStore((state) => state.updateObject)
  const presetControls = getDirectorCharacterPose(character.characterPoseId).controls
  const overrides = character.characterPoseControls ?? {}
  const supportsViewportJoints =
    !character.characterModelId || character.characterModelId === 'ue4-mannequin'

  return (
    <div className="space-y-3 px-4 py-4">
      <div className="flex gap-2.5 rounded-lg border border-line bg-accent p-3 text-contrast/70">
        <MousePointer2 className="mt-0.5 size-3.5 shrink-0 text-contrast/70" />
        <div>
          <p className="text-sm font-medium text-contrast/70">
            {supportsViewportJoints ? '视口关节编辑已开启' : '当前模型暂不支持视口关节编辑'}
          </p>
          <p className="mt-0.5 text-sm leading-4 text-contrast/70">
            {supportsViewportJoints
              ? '点击人偶上的青色关节点，再拖动彩色圆环旋转。'
              : '仍可使用下方滑杆微调当前模型的姿势。'}
          </p>
        </div>
      </div>
      <div>
        <h3 className="font-medium text-contrast">姿势预设</h3>
        <p className="mt-1 text-sm leading-4 text-contrast/38 light:text-muted-foreground">
          选择预设后，还可以继续微调人物关节角度。
        </p>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {directorCharacterPoses.map((pose) => (
          <Button
            key={pose.id}
            type="button"
            size="sm"
            variant="outline"
            className={cn(
              'justify-center px-2 text-sm',
              (character.characterPoseId ?? 'standing') === pose.id &&
                'border-selection bg-nav-active text-contrast/70',
            )}
            onClick={() =>
              updateObject(character.id, {
                characterActionId: 'none',
                characterPoseId: pose.id as DirectorCharacterPoseId,
                characterPoseControls: {},
              })
            }
          >
            {pose.label}
          </Button>
        ))}
      </div>
      <div className="space-y-4 border-t border-line pt-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-medium text-contrast">姿势调节</h3>
            <p className="mt-0.5 text-sm text-contrast/35 light:text-muted-foreground">
              在当前预设基础上微调关节角度
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={Object.keys(overrides).length === 0}
            onClick={() => updateObject(character.id, { characterPoseControls: {} })}
          >
            <RotateCcw className="size-3.5" />
            重置
          </Button>
        </div>
        {poseControlGroups.map((group) => (
          <section
            key={group.title}
            className="space-y-3 rounded-lg border border-line bg-contrast/[0.025] p-3"
          >
            <h4 className="text-sm font-medium text-contrast/62">{group.title}</h4>
            {group.controls.map((control) => {
              const value = overrides[control.key] ?? presetControls[control.key] ?? 0
              return (
                <fieldset key={control.key} className="block">
                  <legend className="mb-1.5 flex items-center justify-between text-sm">
                    <span>{control.label}</span>
                    <span className="text-contrast/38 tabular-nums light:text-muted-foreground">
                      {Math.round(value)}°
                    </span>
                  </legend>
                  <Slider
                    aria-label={control.label}
                    min={'min' in control ? control.min : -90}
                    max={'max' in control ? control.max : 90}
                    step={1}
                    value={[value]}
                    onValueChange={([nextValue]) =>
                      updateObject(character.id, {
                        characterActionId: 'none',
                        characterPoseControls: {
                          ...overrides,
                          [control.key]: nextValue,
                        },
                      })
                    }
                  />
                </fieldset>
              )
            })}
          </section>
        ))}
      </div>
    </div>
  )
}
