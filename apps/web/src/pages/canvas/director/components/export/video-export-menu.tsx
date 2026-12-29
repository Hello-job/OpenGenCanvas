import { canvasMessages } from '@/i18n/messages/canvas'
import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { FieldError } from '@opengencanvas/ui/components/ui/field-error'
import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { Clapperboard, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Input } from '@opengencanvas/ui/components/ui/input'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@opengencanvas/ui/components/ui/beui/select'
import { directorAspectRatioOptions } from '@/pages/canvas/director/utils/aspect-ratio'
import type { DirectorVideoOptions } from '@/pages/canvas/director/rendering/capture'
import { getDirectorTimelineDuration } from '@/pages/canvas/director/utils/camera-motion-timeline'
import { useDirectorDeskSessionStore as session } from '@/pages/canvas/director/store/director-session'
import type { DirectorOutputProps } from '@/pages/canvas/director/components/export/output-toolbar'

function ExportSelect({
  label,
  value,
  onChange,
  children,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  children: ReactNode
}) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger aria-label={label} className="h-8 min-w-0 flex-1">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>{children}</SelectContent>
      </Select>
    </div>
  )
}

export function DirectorVideoExportMenu({
  onExport,
  videoStatus,
  videoSupported,
}: Pick<DirectorOutputProps, 'onExport' | 'videoStatus' | 'videoSupported'>) {
  const project = session((s) => s.project)
  const view = session((s) => s.viewMode)
  const [open, setOpen] = useState(false)
  const [cameraId, setCamera] = useState('director')
  const [aspect, setAspect] = useState<DirectorVideoOptions['aspectRatio']>('16:9')
  const [resolution, setResolution] = useState<DirectorVideoOptions['resolution']>(720)
  const [fps, setFps] = useState<DirectorVideoOptions['fps']>(30)
  const [frames, setFrames] = useState(false)
  const [start, setStart] = useState('0')
  const [end, setEnd] = useState('5')
  const duration = project ? getDirectorTimelineDuration(project) : 0
  const from = Number(start) / (frames ? fps : 1),
    to = Number(end) / (frames ? fps : 1)
  const valid =
    start.trim() !== '' &&
    end.trim() !== '' &&
    Number.isFinite(from) &&
    Number.isFinite(to) &&
    from >= 0 &&
    to <= duration + 0.00001 &&
    from < to &&
    (!frames || (Number.isInteger(Number(start)) && Number.isInteger(Number(end))))
  const changeOpen = (next: boolean) => {
    if (next) {
      setCamera(view === 'camera' && project ? project.activeCameraId : 'director')
      setAspect(project?.aspectRatio ?? 'auto')
      setFps(project?.timelineFps ?? 30)
      setStart('0')
      setEnd(String(frames ? Math.floor(duration * (project?.timelineFps ?? 30)) : duration))
    }
    setOpen(next)
  }
  return (
    <Popover.Root open={open} onOpenChange={changeOpen}>
      <Popover.Trigger asChild>
        <Button
          size="sm"
          variant="primary"
          className="bg-foreground px-2 text-background hover:bg-foreground/90"
        >
          {videoStatus === 'exporting' && <Spinner aria-hidden />}
          {videoStatus === 'exporting' ? '导出中…' : '导出预演'}
        </Button>
      </Popover.Trigger>
      <Popover.Content
        cornerRadius="menu"
        aria-label="导出视频"
        align="end"
        sideOffset={8}
        className="max-h-[75dvh] w-[min(25rem,calc(100vw-1.5rem))] overflow-auto rounded-xl border border-border bg-panel shadow-panel"
      >
        <div className="flex items-center justify-between border-b border-border px-3 py-2">
          <strong className="flex items-center gap-2">
            <Clapperboard className="size-3.5" />
            导出视频
          </strong>
          <Button
            size="icon"
            variant="ghost"
            aria-label="关闭导出设置"
            onClick={() => setOpen(false)}
          >
            <X className="size-3.5" />
          </Button>
        </div>
        <div className="space-y-3 p-3">
          <ExportSelect label="机位来源" value={cameraId} onChange={setCamera}>
            <SelectItem value="director">导演视角 · 当前画面</SelectItem>
            {project?.objects
              .filter((o) => o.kind === 'camera')
              .map((camera) => (
                <SelectItem key={camera.id} value={camera.id}>
                  {camera.name}
                </SelectItem>
              ))}
            <SelectItem
              value="timeline"
              disabled={!project?.cameraTimeline?.tracks.some((track) => track.clips.length)}
            >
              {canvasMessages.directorDesk.camera.timeline}
            </SelectItem>
          </ExportSelect>
          <div className="grid grid-cols-2 gap-3">
            <ExportSelect
              label="画幅"
              value={aspect}
              onChange={(v) => setAspect(v as typeof aspect)}
            >
              {directorAspectRatioOptions

                .map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
            </ExportSelect>
            <ExportSelect
              label="分辨率"
              value={String(resolution)}
              onChange={(v) => setResolution(Number(v) as typeof resolution)}
            >
              {[720, 1080].map((v) => (
                <SelectItem key={v} value={String(v)}>
                  {v}p
                </SelectItem>
              ))}
            </ExportSelect>
          </div>
          <details className="border-t border-border pt-3">
            <summary className="cursor-pointer py-1">
              高级设置
              <span className="float-right text-muted-foreground">
                {valid ? (to - from).toFixed(2) : '—'} 秒 · {fps} fps
              </span>
            </summary>
            <div className="mt-3 space-y-3">
              <div className="flex items-center justify-between">
                导出区间
                <div className="flex gap-1">
                  {['时间', '帧'].map((label, i) => (
                    <Button
                      key={label}
                      size="sm"
                      variant="ghost"
                      aria-pressed={frames === !!i}
                      className="aria-pressed:bg-accent"
                      onClick={() => {
                        if (frames === !!i) return
                        setStart(String(i ? Math.round(from * fps) : Number(from.toFixed(4))))
                        setEnd(String(i ? Math.floor(to * fps) : Number(to.toFixed(4))))
                        setFrames(!!i)
                      }}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {[false, true].map((i) => (
                  <label key={String(i)} className="space-y-1">
                    <span>
                      {i ? '结束' : '开始'}
                      {frames ? '帧' : '时间（秒）'}
                    </span>
                    <Input
                      type="number"
                      min={0}
                      max={frames ? Math.floor(duration * fps) : duration}
                      step={frames ? 1 : 'any'}
                      value={i ? end : start}
                      onChange={(e) => (i ? setEnd : setStart)(e.target.value)}
                    />
                  </label>
                ))}
              </div>
              <ExportSelect
                label="帧率"
                value={String(fps)}
                onChange={(v) => {
                  const value = Number(v) as typeof fps
                  if (frames) {
                    setStart(String(Math.round(from * value)))
                    setEnd(String(Math.floor(to * value)))
                  }
                  setFps(value)
                }}
              >
                {[24, 25, 30, 60, 120].map((v) => (
                  <SelectItem key={v} value={String(v)}>
                    {v} fps
                  </SelectItem>
                ))}
              </ExportSelect>
            </div>
          </details>
          {!valid && <FieldError>导出区间须在时间轴内，结束时间须晚于开始时间</FieldError>}
          {!videoSupported && <Alert>当前浏览器不支持逐帧视频编码</Alert>}
          {videoStatus === 'error' && <Alert>上次导出未完成</Alert>}
        </div>
        <footer className="flex justify-end gap-2 border-t border-border p-3">
          <Button size="sm" variant="secondary" onClick={() => setOpen(false)}>
            取消
          </Button>
          <Button
            size="sm"
            aria-label="导出运镜视频到画布"
            disabled={!videoSupported || !valid || videoStatus === 'exporting'}
            onClick={() => {
              setOpen(false)
              onExport({ cameraId, aspectRatio: aspect, resolution, fps, start: from, end: to })
            }}
          >
            导出
          </Button>
        </footer>
      </Popover.Content>
    </Popover.Root>
  )
}
