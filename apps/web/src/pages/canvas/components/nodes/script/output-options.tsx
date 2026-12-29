import { FieldError } from '@opengencanvas/ui/components/ui/field-error'
import type { CanvasDocument, CanvasNode } from '@/pages/canvas/editor/document'
import type { ModelTemplate } from '@opengencanvas/client/lib/models/parameters'
import { ParameterControl } from '@/pages/canvas/components/parameter-control'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from '@opengencanvas/ui/components/ui/beui/select'
import { scriptMediaVersions } from '@/pages/canvas/editor/script/versions'
import { scriptOutputEligibility } from '@/pages/canvas/editor/script/output-options'

export function ScriptOutputOptions({
  source,
  current,
  kind,
  model,
  shotIds,
  durations,
  onDurationsChange,
  imageVersionIds,
  onImageVersionIdsChange,
  disabled,
}: {
  source: CanvasNode
  current: CanvasDocument
  kind: 'image' | 'video'
  model?: ModelTemplate
  shotIds: string[]
  durations: Record<string, number>
  onDurationsChange: (value: Record<string, number>) => void
  imageVersionIds: Record<string, string>
  onImageVersionIdsChange: (value: Record<string, string>) => void
  disabled?: boolean
}) {
  const selected = source.data.script!.shots.filter((shot) => shotIds.includes(shot.id))
  const duration = model?.fields.find((field) => field.key === 'duration')
  const checks = scriptOutputEligibility(source, current, kind, model, {
    shotIds,
    durations,
    imageVersionIds,
    promptMode: 'structured',
  })
  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-3" aria-label="逐镜输出选项">
      {selected.map((shot) => {
        const number = source.data.script!.shots.indexOf(shot) + 1
        const versions = scriptMediaVersions(source, current.nodes, shot.id, 'image')
        const chosen = imageVersionIds[shot.id]
        const active = versions.find((version) => version.id === chosen)
        const check = checks.shots.find((item) => item.id === shot.id)
        return (
          <div
            key={shot.id}
            className="space-y-2 border-b border-line pb-3 last:border-0 last:pb-0"
          >
            <p className="flex gap-2 font-medium">
              <span>镜头 {number}</span>
              <span className="font-normal text-muted-foreground">
                {check?.referenceCount ?? 0} 张参考图
              </span>
            </p>
            {kind === 'video' && (
              <>
                <Select
                  value={chosen || 'assets'}
                  disabled={disabled}
                  onValueChange={(value) => {
                    const next = { ...imageVersionIds }
                    if (value === 'assets') delete next[shot.id]
                    else next[shot.id] = value
                    onImageVersionIdsChange(next)
                  }}
                >
                  <SelectTrigger aria-label={`镜头 ${number} 视频图源`} className="h-8 text-sm">
                    {chosen
                      ? active
                        ? `图片版本 ${versions.indexOf(active) + 1}${active.isActive ? ' · 当前' : ''}`
                        : '图片版本不可用'
                      : '直接使用资产'}
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="assets" label="直接使用资产">
                      直接使用资产
                    </SelectItem>
                    {versions.map((version, index) => (
                      <SelectItem
                        key={version.id}
                        value={version.id}
                        disabled={!version.media}
                        label={`图片版本 ${index + 1}`}
                      >
                        图片版本 {index + 1}
                        {version.isActive ? ' · 当前' : ''}
                        {!version.media ? ' · 不可用' : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {duration ? (
                  <ParameterControl
                    field={{ ...duration, label: `镜头 ${number} 时长` }}
                    value={durations[shot.id] ?? shot.duration}
                    onBegin={() => {}}
                    onEnd={() => {}}
                    change={(value) => {
                      if (typeof value === 'number' && !disabled)
                        onDurationsChange({ ...durations, [shot.id]: value })
                    }}
                  />
                ) : (
                  <p className="text-muted-foreground">时长 {shot.duration} 秒</p>
                )}
              </>
            )}
            {!!check?.errors.length && <FieldError>{check.errors.join('；')}</FieldError>}
          </div>
        )
      })}
      {!selected.length && <p className="text-muted-foreground">请选择镜头</p>}
    </fieldset>
  )
}
