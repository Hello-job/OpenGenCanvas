import { studioMessages } from '@/i18n/messages/studio'
import { useStore } from 'zustand'
import { Copy, Eye, EyeOff, Focus, Trash2, Video } from 'lucide-react'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Input, Select } from '@opengencanvas/ui/components/ui/input'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import type { StudioSession } from '@/pages/studio/store/studio-session'
import type { StudioRuntime } from '@/pages/studio/rendering/runtime'
import type { StudioTreeItem, StudioVector } from '@/types/studio'
import { StudioNumber, StudioVectorField } from '@/pages/studio/components/fields'
import { StudioActorInspector } from '@/pages/studio/components/inspector/actor-inspector'
export { StudioNumber, StudioVectorField } from '@/pages/studio/components/fields'
import { cameraPath } from '@/pages/studio/scene/document'

export function StudioInspector({
  session,
  runtime,
  onDrawActor,
}: {
  session: StudioSession
  runtime: () => StudioRuntime | null
  onDrawActor: (id: string) => void
}) {
  const selectedId = useStore(session.store, (s) => s.selectedId),
    tree = useStore(session.store, (s) => s.tree),
    document = useStore(session.store, (s) => s.document),
    disabled = useStore(session.store, (s) => !s.hydrated || s.exporting || s.mode === 'conflict')
  const item = tree.find((row) => row.id === selectedId)
  const edit = session.edit
  function path(preset: 'orbit' | 'dolly' | 'crane' | 'follow' | 'hold') {
    if (!item) return
    const next = cameraPath(
      item.id,
      item.position,
      [0, 0.8, 0],
      document.duration,
      preset === 'follow' || preset === 'hold' ? 'dolly' : preset,
    )
    if (preset === 'hold') {
      next.name = '固定'
      next.points = [item.position, item.position]
    }
    if (preset === 'follow') {
      const candidates = tree.filter(
        (row) => row.kind !== 'camera' && row.kind !== 'light' && row.visible,
      )
      const target =
        candidates.find((row) => row.kind === 'group' && row.depth > 0) ?? candidates[0]
      if (!target) return
      next.name = '跟拍'
      next.tracking = 'follow'
      next.shotSize = 'full'
      next.height = 'eye'
      next.followSpace = 'world'
      next.targetId = target.id
      next.points = [
        [0, 2, -5],
        [0, 2, -5],
      ]
      next.lookAt = [0, 1, 0]
    }
    edit((doc) => ({
      ...doc,
      paths: [...doc.paths.filter((p) => p.cameraId !== item.id), next],
      shots: doc.shots.length
        ? doc.shots
        : [{ id: crypto.randomUUID(), cameraId: item.id, start: 0, end: doc.duration }],
    }))
  }
  function update(patch: Partial<StudioTreeItem>) {
    if (item) session.update(item, patch)
  }
  const entity = document.entities.find((entry) => entry.id === selectedId)
  return (
    <fieldset disabled={disabled} className="space-y-6 p-4 text-sm">
      {item ? (
        <>
          <div className="flex items-center gap-1">
            <Input
              aria-label="对象名称"
              value={item.name}
              maxLength={128}
              onChange={(event) => {
                if (event.currentTarget.value.trim()) update({ name: event.currentTarget.value })
              }}
              className="h-8 flex-1 border-transparent bg-transparent p-1 text-sm focus-visible:outline-none"
            />
            <IconButton
              aria-label="聚焦对象"
              onClick={() => {
                session.store.setState({ cameraId: null })
                runtime()?.frameSelection()
              }}
            >
              <Focus />
            </IconButton>
            <IconButton
              aria-label={item.visible ? '隐藏对象' : '显示对象'}
              onClick={() => update({ visible: !item.visible })}
            >
              {item.visible ? <Eye /> : <EyeOff />}
            </IconButton>
          </div>
          <StudioVectorField
            label="位置"
            value={item.position}
            onChange={(position) => update({ position })}
          />
          <StudioVectorField
            label={studioMessages.rotate}
            value={item.rotation}
            degrees
            onChange={(rotation) => update({ rotation })}
          />
          <StudioVectorField
            label={studioMessages.scale}
            value={item.scale}
            scale
            onChange={(scale) => update({ scale })}
          />
          {item.color && (
            <label className="flex items-center justify-between text-contrast/55 light:text-muted-foreground">
              颜色
              <input
                type="color"
                aria-label="对象颜色"
                className="h-8 w-16 cursor-pointer rounded border-0 bg-transparent"
                value={item.color}
                onChange={(event) => update({ color: event.currentTarget.value })}
              />
            </label>
          )}
          {entity &&
            ['box', 'sphere', 'plane', 'cone', 'torus', 'cylinder'].includes(entity.kind) && (
              <>
                <StudioNumber
                  label="金属度"
                  value={entity.metalness}
                  min={0}
                  max={1}
                  onChange={(metalness) =>
                    edit((doc) => ({
                      ...doc,
                      entities: doc.entities.map((e) =>
                        e.id === entity.id ? { ...e, metalness } : e,
                      ),
                    }))
                  }
                />
                <StudioNumber
                  label="粗糙度"
                  value={entity.roughness}
                  min={0}
                  max={1}
                  onChange={(roughness) =>
                    edit((doc) => ({
                      ...doc,
                      entities: doc.entities.map((e) =>
                        e.id === entity.id ? { ...e, roughness } : e,
                      ),
                    }))
                  }
                />
              </>
            )}
          {item.kind === 'light' && entity && (
            <StudioNumber
              label="强度"
              value={entity.intensity ?? 5}
              min={0}
              max={100}
              onChange={(intensity) =>
                edit((doc) => ({
                  ...doc,
                  entities: doc.entities.map((e) => (e.id === entity.id ? { ...e, intensity } : e)),
                }))
              }
            />
          )}
          {item.kind === 'camera' && (
            <>
              <StudioNumber
                label="视场角"
                value={item.fov ?? 45}
                min={10}
                max={120}
                step={1}
                onChange={(fov) => update({ fov })}
              />
              <div className="flex flex-wrap gap-2">
                {(['hold', 'orbit', 'dolly', 'crane', 'follow'] as const).map((preset, i) => (
                  <Button
                    key={preset}
                    size="sm"
                    variant="secondary"
                    disabled={
                      preset === 'follow' &&
                      !tree.some(
                        (row) => row.kind !== 'camera' && row.kind !== 'light' && row.visible,
                      )
                    }
                    onClick={() => path(preset)}
                  >
                    {['固定', '环绕', '推进', '升降', '跟拍'][i]}
                  </Button>
                ))}
              </div>
              <Button
                size="sm"
                variant="secondary"
                className="w-full"
                onClick={() => session.store.setState({ cameraId: item.id })}
              >
                <Video className="size-3.5" />
                查看机位
              </Button>
            </>
          )}
          {item.kind !== 'camera' && item.kind !== 'light' && (
            <StudioActorInspector
              session={session}
              item={item}
              onDraw={() => onDrawActor(item.id)}
            />
          )}
          <div className="flex justify-end gap-1 border-t border-line pt-3">
            {entity && (
              <IconButton
                aria-label="复制对象"
                onClick={() => {
                  const copy = {
                    ...structuredClone(entity),
                    id: crypto.randomUUID(),
                    name: `${entity.name} 副本`,
                    position: [
                      entity.position[0] + 1,
                      entity.position[1],
                      entity.position[2],
                    ] as StudioVector,
                  }
                  edit((doc) => ({ ...doc, entities: [...doc.entities, copy] }))
                  session.store.setState({ selectedId: copy.id })
                }}
              >
                <Copy />
              </IconButton>
            )}
            <IconButton
              aria-label="删除对象"
              onClick={() => {
                session.remove(item.id)
                session.store.setState({ selectedId: null })
              }}
            >
              <Trash2 />
            </IconButton>
          </div>
        </>
      ) : (
        <>
          <label className="flex items-center justify-between text-contrast/55 light:text-muted-foreground">
            背景
            <input
              aria-label="背景颜色"
              type="color"
              value={document.background}
              className="h-8 w-16 cursor-pointer border-0 bg-transparent"
              onChange={(event) =>
                edit((doc) => ({ ...doc, background: event.currentTarget.value }))
              }
            />
          </label>
          <StudioNumber
            label="环境亮度"
            value={document.environmentIntensity}
            min={0}
            max={10}
            onChange={(environmentIntensity) => edit((doc) => ({ ...doc, environmentIntensity }))}
          />
          <StudioNumber
            label="时长"
            value={document.duration}
            min={0.2}
            max={600}
            step={1}
            onChange={(duration) =>
              edit((doc) => ({
                ...doc,
                duration,
                paths: doc.paths.filter((p) => p.start + p.duration <= duration),
                shots: doc.shots
                  .filter((s) => s.start < duration - 0.01)
                  .map((s) => ({ ...s, end: Math.min(s.end, duration) })),
                actorTracks: doc.actorTracks?.map((track) => ({
                  ...track,
                  keys: track.keys.map((key) => ({
                    ...key,
                    time: (key.time * duration) / doc.duration,
                  })),
                })),
              }))
            }
          />
          <label className="flex items-center justify-between text-contrast/55 light:text-muted-foreground">
            画面比例
            <Select
              aria-label="画面比例"
              value={document.aspectRatio}
              className="h-8 w-24 rounded-md border-contrast/5 bg-contrast/5 px-2 py-1 text-sm"
              onChange={(event) =>
                edit((doc) => ({
                  ...doc,
                  aspectRatio: event.currentTarget.value as typeof doc.aspectRatio,
                }))
              }
            >
              {['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'].map((ratio) => (
                <option key={ratio}>{ratio}</option>
              ))}
            </Select>
          </label>
        </>
      )}
      {item?.kind === 'camera' &&
        document.paths
          .filter((p) => p.cameraId === item.id)
          .map((path) => (
            <fieldset key={path.id} className="space-y-3 border-t border-line pt-4">
              <legend className="pt-4 text-contrast/65">{path.name}</legend>
              <StudioNumber
                label="开始"
                value={path.start}
                min={0}
                max={document.duration - path.duration}
                onChange={(start) =>
                  edit((doc) => ({
                    ...doc,
                    paths: doc.paths.map((p) => (p.id === path.id ? { ...p, start } : p)),
                  }))
                }
              />
              <StudioNumber
                label="持续"
                value={path.duration}
                min={0.2}
                max={document.duration - path.start}
                onChange={(duration) =>
                  edit((doc) => ({
                    ...doc,
                    paths: doc.paths.map((p) => (p.id === path.id ? { ...p, duration } : p)),
                  }))
                }
              />
              <label className="flex items-center justify-between gap-3 text-contrast/55 light:text-muted-foreground">
                目标
                <Select
                  aria-label="跟随目标"
                  className="h-8 w-40 border-contrast/5 bg-contrast/5 p-1"
                  value={path.targetId ?? ''}
                  onChange={(event) => {
                    const targetId = event.currentTarget.value
                    const converted = !targetId
                      ? runtime()?.convertPathTracking(path, 'look-at')
                      : null
                    edit((doc) => ({
                      ...doc,
                      paths: doc.paths.map((p) =>
                        p.id === path.id
                          ? {
                              ...(converted ?? p),
                              targetId: targetId || undefined,
                              tracking: targetId ? p.tracking : 'look-at',
                            }
                          : p,
                      ),
                    }))
                  }}
                >
                  <option value="">固定注视点</option>
                  {path.targetId && !tree.some((row) => row.id === path.targetId) && (
                    <option value={path.targetId}>目标已不存在</option>
                  )}
                  {tree
                    .filter((row) => row.kind !== 'camera' && row.kind !== 'light')
                    .map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.name}
                      </option>
                    ))}
                </Select>
              </label>
              {path.targetId && (
                <label className="flex items-center justify-between text-contrast/55 light:text-muted-foreground">
                  跟随方式
                  <Select
                    aria-label="跟随方式"
                    className="h-8 w-40 border-contrast/5 bg-contrast/5 p-1"
                    value={path.tracking ?? 'look-at'}
                    onChange={(event) => {
                      const tracking = event.currentTarget.value as 'follow' | 'look-at'
                      const next = runtime()?.convertPathTracking(path, tracking)
                      if (next)
                        edit((doc) => ({
                          ...doc,
                          paths: doc.paths.map((p) => (p.id === path.id ? next : p)),
                        }))
                    }}
                  >
                    <option value="look-at">仅朝向目标</option>
                    <option value="follow">第三人称跟拍</option>
                  </Select>
                </label>
              )}
              {path.targetId &&
                (
                  [
                    [
                      'shotSize',
                      '景别',
                      [
                        ['', '自定'],
                        ['full', '全景'],
                        ['medium', '中景'],
                        ['close', '近景'],
                      ],
                    ],
                    [
                      'height',
                      '机位高度',
                      [
                        ['', '自定'],
                        ['low', '低'],
                        ['eye', '平视'],
                        ['high', '高'],
                      ],
                    ],
                    [
                      'followSpace',
                      '跟随方向',
                      [
                        ['subject', '随人物转向'],
                        ['world', '保持方向'],
                      ],
                    ],
                  ] as const
                )
                  .filter(([key]) => key !== 'followSpace' || path.tracking === 'follow')
                  .map(([key, label, options]) => (
                    <label
                      key={key}
                      className="flex items-center justify-between text-contrast/55 light:text-muted-foreground"
                    >
                      {label}
                      <Select
                        aria-label={label}
                        value={path[key] ?? (key === 'followSpace' ? 'subject' : '')}
                        className="h-8 w-40 border-contrast/5 bg-contrast/5 p-1"
                        onChange={(event) => {
                          const value = event.currentTarget.value
                          edit((doc) => ({
                            ...doc,
                            paths: doc.paths.map((p) =>
                              p.id === path.id
                                ? {
                                    ...p,
                                    [key]: value || undefined,
                                    ...(key === 'height' && value && !p.shotSize
                                      ? { shotSize: 'full' as const }
                                      : {}),
                                  }
                                : p,
                            ),
                          }))
                        }}
                      >
                        {options.map(([value, name]) => (
                          <option key={value} value={value}>
                            {name}
                          </option>
                        ))}
                      </Select>
                    </label>
                  ))}
              <StudioVectorField
                label={path.tracking === 'follow' ? '注视偏移' : '注视点'}
                value={path.lookAt}
                onChange={(lookAt) =>
                  edit((doc) => ({
                    ...doc,
                    paths: doc.paths.map((p) => (p.id === path.id ? { ...p, lookAt } : p)),
                  }))
                }
              />
              <label className="flex items-center justify-between text-contrast/55 light:text-muted-foreground">
                缓动
                <Select
                  aria-label="路径缓动"
                  className="h-8 w-28 border-contrast/5 bg-contrast/5 p-1"
                  value={path.easing}
                  onChange={(event) =>
                    edit((doc) => ({
                      ...doc,
                      paths: doc.paths.map((p) =>
                        p.id === path.id
                          ? { ...p, easing: event.currentTarget.value as typeof p.easing }
                          : p,
                      ),
                    }))
                  }
                >
                  {(['linear', 'ease-in', 'ease-out', 'ease-in-out'] as const).map((v, i) => (
                    <option key={v} value={v}>
                      {['匀速', '渐入', '渐出', '渐入渐出'][i]}
                    </option>
                  ))}
                </Select>
              </label>
              {path.points.map((point, index) => (
                <StudioVectorField
                  key={index}
                  label={`${path.tracking === 'follow' ? '跟拍偏移' : '路径点'} ${index + 1}`}
                  value={point}
                  onChange={(value) =>
                    edit((doc) => ({
                      ...doc,
                      paths: doc.paths.map((p) =>
                        p.id === path.id
                          ? { ...p, points: p.points.map((v, i) => (i === index ? value : v)) }
                          : p,
                      ),
                    }))
                  }
                />
              ))}
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  edit((doc) => ({ ...doc, paths: doc.paths.filter((p) => p.id !== path.id) }))
                }
              >
                删除路径
              </Button>
            </fieldset>
          ))}
    </fieldset>
  )
}
