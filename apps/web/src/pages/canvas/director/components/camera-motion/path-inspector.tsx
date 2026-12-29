import { Trash2 } from 'lucide-react'

import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Input } from '@opengencanvas/ui/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@opengencanvas/ui/components/ui/beui/select'
import { Switch } from '@opengencanvas/ui/components/ui/beui/switch'
import type { DirectorCameraPath } from '@/types/director'
import { VectorInput } from '@/pages/canvas/director/components/vector-input'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'
import {
  DEFAULT_DIRECTOR_CAMERA_LOOK_AT_POSITION,
  getDirectorCameraLookAtPosition,
} from '@/pages/canvas/director/utils/camera-look-at'

export function DirectorCameraPathInspector({ path }: { path: DirectorCameraPath }) {
  const project = useDirectorDeskSessionStore((state) => state.project)
  const selectedPointId = useDirectorDeskSessionStore((state) => state.selectedCameraPathPointId)
  const updatePath = useDirectorDeskSessionStore((state) => state.updateCameraPath)
  const updatePoint = useDirectorDeskSessionStore((state) => state.updateCameraPathPoint)
  const removePath = useDirectorDeskSessionStore((state) => state.removeCameraPath)
  const point = path.points.find((candidate) => candidate.id === selectedPointId)

  return (
    <div className="space-y-5 p-4">
      <label className="block space-y-1.5">
        <span className="text-contrast/45 light:text-muted-foreground">路径名称</span>
        <Input
          value={path.name}
          onChange={(event) => updatePath(path.id, { name: event.currentTarget.value })}
        />
      </label>
      <div className="flex items-center justify-between rounded-lg bg-contrast/[0.035] p-3">
        <div>
          <p className="text-contrast/75">闭合路径</p>
          <p className="mt-0.5 text-sm text-contrast/35 light:text-muted-foreground">
            首尾连接，适合环绕运镜
          </p>
        </div>
        <Switch
          checked={path.closed}
          onCheckedChange={(closed) => updatePath(path.id, { closed })}
        />
      </div>
      <label className="block space-y-1.5">
        <span className="text-contrast/45 light:text-muted-foreground">缓动</span>
        <Select
          value={path.easing}
          onValueChange={(easing) =>
            updatePath(path.id, {
              easing: easing as DirectorCameraPath['easing'],
            })
          }
        >
          <SelectTrigger aria-label="缓动">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="linear">线性</SelectItem>
            <SelectItem value="ease-in">缓入</SelectItem>
            <SelectItem value="ease-out">缓出</SelectItem>
            <SelectItem value="ease-in-out">缓入缓出</SelectItem>
          </SelectContent>
        </Select>
      </label>
      <label className="block space-y-1.5">
        <span className="text-contrast/45 light:text-muted-foreground">镜头始终朝向</span>
        <Select
          value={path.lookAtTargetId ?? 'fixed-focus'}
          onValueChange={(lookAtTargetId) =>
            updatePath(path.id, {
              lookAtTargetId: lookAtTargetId === 'fixed-focus' ? undefined : lookAtTargetId,
              lookAtPosition: path.lookAtPosition ?? [...DEFAULT_DIRECTOR_CAMERA_LOOK_AT_POSITION],
            })
          }
        >
          <SelectTrigger aria-label="镜头始终朝向">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="fixed-focus">固定注视点</SelectItem>
            {project?.objects
              .filter((object) => object.kind === 'character' && object.visible !== false)
              .map((object) => (
                <SelectItem key={object.id} value={object.id}>
                  {object.name}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
        <span className="block text-sm text-contrast/35 light:text-muted-foreground">
          默认注视场景原点上方，也可以绑定一个角色。
        </span>
      </label>
      {!path.lookAtTargetId ? (
        <fieldset className="block space-y-1.5">
          <legend className="text-contrast/45 light:text-muted-foreground">固定注视点位置</legend>
          <VectorInput
            value={getDirectorCameraLookAtPosition(path)}
            onChange={(lookAtPosition) => updatePath(path.id, { lookAtPosition })}
          />
        </fieldset>
      ) : null}
      {point ? (
        <div className="space-y-4 border-t border-border pt-4">
          <div>
            <h3 className="font-medium text-contrast">控制点 {path.points.indexOf(point) + 1}</h3>
            <p className="mt-0.5 text-sm text-contrast/35 light:text-muted-foreground">
              拖动视口手柄或输入精确数值
            </p>
          </div>
          <fieldset className="block space-y-1.5">
            <legend className="text-contrast/45 light:text-muted-foreground">位置</legend>
            <VectorInput
              value={point.position}
              onChange={(position) => updatePoint(path.id, point.id, { position })}
            />
          </fieldset>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                ['速度', 'speed', 0.1],
                ['侧倾', 'roll', 1],
                ['视场角', 'fov', 1],
              ] as const
            ).map(([label, key, step]) => (
              <label key={key} className="space-y-1.5">
                <span className="text-contrast/45 light:text-muted-foreground">{label}</span>
                <Input
                  type="number"
                  step={step}
                  value={point[key]}
                  onChange={(event) =>
                    updatePoint(path.id, point.id, {
                      [key]: Number(event.currentTarget.value),
                    })
                  }
                />
              </label>
            ))}
          </div>
        </div>
      ) : (
        <p className="rounded-lg border border-dashed border-border px-3 py-5 text-center text-sm text-contrast/35 light:text-muted-foreground">
          在视口中选择一个控制点，可编辑位置、速度、侧倾和视场角。
        </p>
      )}
      <Button className="w-full" variant="secondary" onClick={() => removePath(path.id)}>
        <Trash2 className="size-3.5" />
        删除路径及相关片段
      </Button>
    </div>
  )
}
