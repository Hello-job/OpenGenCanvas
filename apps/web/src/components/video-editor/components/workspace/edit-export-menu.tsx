import { Fragment, useRef, useState, type RefObject } from 'react'
import { ChevronDown, Download, FileArchive, PanelsTopLeft } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from '@/components/video-editor/components/controls/dialog'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/video-editor/components/controls/select'
import { useI18n } from '../../video-editor-context'
import {
  EDIT_FRAME_RATES,
  EDIT_RESOLUTIONS,
  type VideoEditDocument,
  type VideoEditorExportSettings,
} from '../../types'
import {
  EDIT_FRAME_RATE,
  previewDuration,
  formatClock,
  projectSize,
  nearestResolution,
} from '../../utils/timeline'

export type ProjectExportActions = {
  packing: boolean
  groups: {
    id: string
    label?: string
    actions: {
      id: string
      label: string
      iconSrc?: string
      disabled?: boolean
      onSelect: () => void
    }[]
  }[]
}

const menuLabelClass = 'px-3 py-1 text-xs font-normal text-muted-foreground'
const menuItemClass =
  'min-h-9 gap-3 rounded-control px-3 py-1.5 text-sm font-normal text-foreground focus:bg-surface-hover focus:text-foreground'

export function EditExportMenu({
  disabled,
  loading = false,
  actions,
  recommendedResolution,
  projectResolution,
  frameRate = EDIT_FRAME_RATE,
  onExport,
  doc,
  stageRef,
  title = '',
  onOpen,
  projectExport,
}: {
  disabled: boolean
  loading?: boolean
  actions: { id: string; label: string }[]
  recommendedResolution?: VideoEditorExportSettings['resolution']
  projectResolution?: VideoEditorExportSettings['resolution']
  frameRate?: VideoEditDocument['frameRate']
  doc?: VideoEditDocument
  stageRef?: RefObject<HTMLDivElement | null>
  title?: string
  onOpen?: () => void
  projectExport?: ProjectExportActions
  onExport: (destination: string, settings: VideoEditorExportSettings) => void
}) {
  const { t } = useI18n()
  const [destination, setDestination] = useState<string>()
  const [name, setName] = useState(title)
  const [format, setFormat] = useState<VideoEditorExportSettings['format']>('mp4')
  const [fps, setFps] = useState(frameRate)
  const [mute, setMute] = useState(false)
  const [chosen, setChosen] = useState<{
    project?: VideoEditorExportSettings['resolution']
    value: VideoEditorExportSettings['resolution']
  }>()
  const resolution =
    (chosen?.project === projectResolution ? chosen?.value : undefined) ??
    projectResolution ??
    recommendedResolution ??
    1080
  const trigger = useRef<HTMLButtonElement>(null)
  const projectGroups = projectExport?.groups ?? []
  const projectActions = projectGroups.flatMap((group) => group.actions)
  const busy = loading || (projectExport?.packing ?? false)
  const videoDisabled = disabled || busy
  const showMenu = actions.length > 1 || projectActions.length > 0
  if (!actions.length && !projectActions.length) return null
  const open = (id: string) => {
    onOpen?.()
    setName(title)
    setFps(frameRate)
    setMute(false)
    setFormat('mp4')
    setDestination(id)
  }
  const submit = () => {
    if (!destination || videoDisabled) return
    const fileName = name
      .trim()
      .replace(/\.(mp4|mov|webm)$/i, '')
      .replace(/[\\/:*?"<>|]/g, '-')
      .trim()
    onExport(destination, {
      resolution,
      format,
      ...(fileName ? { fileName } : {}),
      ...(fps !== frameRate ? { frameRate: fps } : {}),
      ...(mute ? { mute: true } : {}),
    })
    setDestination(undefined)
  }
  const button = (
    <Button
      ref={trigger}
      disabled={
        (!actions.length || videoDisabled) &&
        (loading || projectActions.every((action) => action.disabled))
      }
      aria-busy={busy || undefined}
      aria-label={t(busy ? 'videoEditor.exportingButton' : 'videoEditor.exportMenu')}
      onClick={showMenu ? undefined : () => open(actions[0].id)}
      className="h-7 min-w-[92px] gap-1.5 rounded-lg bg-foreground px-3 text-xs font-normal text-background hover:bg-foreground/90 hover:text-background"
    >
      {busy ? (
        <>
          <Spinner className="size-3.5" />
          {t('videoEditor.exportingButton')}
        </>
      ) : (
        <>
          {t('videoEditor.exportMenu')}
          <ChevronDown className="size-3" />
        </>
      )}
    </Button>
  )
  const field = (
    label: string,
    value: string,
    options: { value: string; label: string }[],
    change: (v: string) => void,
  ) => (
    <>
      <span className="text-muted-foreground">{label}</span>
      <Select value={value} onValueChange={change}>
        <SelectTrigger
          aria-label={label}
          className="h-9 min-w-0 rounded-lg border-0 bg-surface-raised text-sm text-foreground hover:bg-field"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="video-editor bg-surface-raised text-foreground">
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </>
  )
  const size = doc && projectSize(doc, resolution)
  const ratio = doc?.aspectRatio
  const custom =
    doc && typeof ratio === 'object' && ratio.pixels
      ? nearestResolution(ratio.width, ratio.height)
      : undefined
  const pixels = doc && custom && projectSize(doc, custom)
  const duration = doc ? previewDuration(doc) : 0
  const mb = size
    ? Math.max(
        1,
        Math.round(
          ((4.2 *
            Math.max(0.1, (size.width * size.height) / 2073600) *
            Math.max(0.5, fps / 30) ** 0.75 +
            (mute ? 0 : 0.192)) *
            duration) /
            8,
        ),
      )
    : 0
  return (
    <>
      {!showMenu ? (
        button
      ) : (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>{button}</DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            sideOffset={6}
            onKeyDown={(event) => event.stopPropagation()}
            className="video-editor max-h-[var(--radix-dropdown-menu-content-available-height)] w-52 min-w-0 overflow-y-auto rounded-navigation border-border-strong bg-surface p-2 text-foreground"
          >
            {actions.length > 0 && (
              <DropdownMenuGroup aria-label={t('videoEditor.exportDestination')}>
                <DropdownMenuLabel className={menuLabelClass}>
                  {t('videoEditor.exportDestination')}
                </DropdownMenuLabel>
                {actions.map((action) => (
                  <DropdownMenuItem
                    key={action.id}
                    disabled={videoDisabled}
                    className={menuItemClass}
                    onSelect={() => open(action.id)}
                  >
                    {action.id === 'download' ? (
                      <Download aria-hidden="true" className="size-4" />
                    ) : (
                      <PanelsTopLeft aria-hidden="true" className="size-4" />
                    )}
                    {action.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            )}
            {projectGroups.map((group, index) => (
              <Fragment key={group.id}>
                {(actions.length > 0 || index > 0) && (
                  <DropdownMenuSeparator className="mx-2 my-1.5 bg-border-strong" />
                )}
                <DropdownMenuGroup aria-label={group.label}>
                  {group.label && (
                    <DropdownMenuLabel className={menuLabelClass}>{group.label}</DropdownMenuLabel>
                  )}
                  {group.actions.map((action) => (
                    <DropdownMenuItem
                      key={action.id}
                      disabled={loading || action.disabled}
                      className={menuItemClass}
                      onSelect={action.onSelect}
                    >
                      {action.iconSrc ? (
                        <img
                          src={action.iconSrc}
                          alt=""
                          width={16}
                          height={16}
                          className="pointer-events-none size-4 shrink-0 object-contain"
                        />
                      ) : (
                        <FileArchive aria-hidden="true" className="size-4" />
                      )}
                      {action.label}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>
              </Fragment>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <Dialog
        open={!!destination && !videoDisabled}
        onOpenChange={(v) => {
          if (!v) setDestination(undefined)
        }}
      >
        <DialogContent
          aria-describedby={undefined}
          closeLabel={t('videoEditor.cancel')}
          onCloseAutoFocus={(e) => {
            e.preventDefault()
            trigger.current?.focus({ preventScroll: true })
          }}
          onKeyDown={(e) => e.stopPropagation()}
          className="video-editor max-h-[90dvh] max-w-[720px] overflow-y-auto rounded-3xl border-border bg-surface p-6 text-sm text-foreground"
        >
          <DialogTitle className="mb-6 text-base font-medium">
            {t('videoEditor.exportSettings')}
          </DialogTitle>
          <div className="flex flex-col gap-6 sm:flex-row">
            {stageRef && (
              <div className="grid min-h-0 min-w-0 flex-1 place-items-center overflow-hidden rounded-xl bg-black max-sm:hidden">
                <canvas
                  aria-hidden
                  className="h-56 w-full object-contain"
                  ref={(canvas) => {
                    const frames =
                      stageRef.current?.querySelectorAll<HTMLCanvasElement>('.edit-preview-canvas')
                    const frame = frames?.[0]
                    if (!canvas || !frame?.width || !frame.height) return
                    canvas.width = 444
                    canvas.height = Math.max(1, Math.round((444 * frame.height) / frame.width))
                    const ctx = canvas.getContext('2d')
                    frames?.forEach((layer) =>
                      ctx?.drawImage(layer, 0, 0, canvas.width, canvas.height),
                    )
                  }}
                />
              </div>
            )}
            <div className="grid min-w-0 flex-1 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-5 gap-y-3">
              <span className="text-muted-foreground">{t('videoEditor.outputName')}</span>
              <Input
                aria-label={t('videoEditor.outputName')}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="h-9 rounded-lg border-0 bg-surface-raised"
              />
              {field(
                t('videoEditor.exportContainer'),
                format,
                [
                  { value: 'mp4', label: 'MP4' },
                  ...(destination === 'canvas'
                    ? []
                    : [
                        { value: 'mov', label: 'MOV' },
                        { value: 'webm', label: 'WebM' },
                      ]),
                ],
                (v) => {
                  if (v === 'mp4' || v === 'mov' || v === 'webm') setFormat(v)
                },
              )}
              {field(
                t('videoEditor.exportResolution'),
                String(resolution),
                EDIT_RESOLUTIONS.map((v) => {
                  let label = v + 'P'
                  if (v === custom && pixels) label = pixels.width + ' × ' + pixels.height
                  else if (v === recommendedResolution)
                    label = t('videoEditor.recommendedResolution', {
                      resolution: v,
                    })
                  return { value: String(v), label }
                }),
                (v) => {
                  const value = EDIT_RESOLUTIONS.find((n) => n === Number(v))
                  if (value) setChosen({ project: projectResolution, value })
                },
              )}
              {field(
                t('videoEditor.projectFrameRate'),
                String(fps),
                EDIT_FRAME_RATES.map((v) => ({
                  value: String(v),
                  label: v + ' fps',
                })),
                (v) => {
                  const value = EDIT_FRAME_RATES.find((n) => n === Number(v))
                  if (value) setFps(value)
                },
              )}
              {field(
                t('videoEditor.outputAudio'),
                mute ? 'mute' : 'sound',
                [
                  { value: 'sound', label: t('videoEditor.withSound') },
                  { value: 'mute', label: t('videoEditor.withoutSound') },
                ],
                (v) => setMute(v === 'mute'),
              )}
            </div>
          </div>
          <footer className="mt-6 flex flex-wrap items-center justify-end gap-2">
            {size && (
              <span className="me-auto text-xs text-muted-foreground tabular-nums">
                {formatClock(duration)}
                {'  ·  '}
                {size.width} × {size.height}
                {'  ·  '}≈ {mb} MB
              </span>
            )}
            <Button variant="ghost" onClick={() => setDestination(undefined)}>
              {t('videoEditor.cancel')}
            </Button>
            <Button
              className="bg-foreground text-background hover:bg-foreground/90"
              onClick={submit}
            >
              {t('videoEditor.confirmExport')}
            </Button>
          </footer>
        </DialogContent>
      </Dialog>
    </>
  )
}
