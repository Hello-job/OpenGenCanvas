import { useState } from 'react'
import {
  Check,
  ChevronDown,
  Frame,
  Clapperboard,
  Music2,
  ScanLine,
  Sparkles,
  Video,
} from 'lucide-react'
import * as Popover from '@openmera/ui/components/ui/beui/popover'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import { Tooltip } from '@openmera/ui/components/ui/beui/tooltip'
import { FormError } from '@openmera/ui/components/ui/form-error'
import { cn } from '@openmera/ui/lib/utils'
import { canvasMessages } from '@/i18n/messages/canvas'
import { useCanvasEditor, useCanvasNodeWritable } from '../../context'
import { useCanvasModels } from '../../../hooks/use-canvas-data'
import type { CanvasNode } from '../../../editor/document'
import {
  automaticVideoLabel,
  suggestedVideoMode,
  videoModeIssues,
  type VideoMode,
} from '../../../editor/video/reference-mode'
import { NodeHistoryButton } from '../generation-history/node-history-button'

const t = canvasMessages.videoPrompt
const modes = Object.keys(t.modes) as VideoMode[]

type VideoProps = { node: CanvasNode; inputs: CanvasNode[] }
const icons = {
  auto: Video,
  reference: Sparkles,
  frames: Frame,
  edit: ScanLine,
  draft: Clapperboard,
  final: Clapperboard,
}

export function VideoModePicker({ node, inputs }: VideoProps) {
  const editor = useCanvasEditor()
  const writable = useCanvasNodeWritable(node.id)
  const { catalog } = useCanvasModels(editor)
  const model = catalog.find((m) => m.id === node.data.generation?.modelId)
  const mode = node.data.authoring?.videoMode ?? 'auto'
  const [open, setOpen] = useState(false)
  const auto = automaticVideoLabel(inputs, model)
  const label = mode === 'auto' ? auto : t.modes[mode]
  const Icon = mode === 'auto' && auto === t.modes.reference ? Sparkles : icons[mode]
  const available =
    model?.supportsSeedanceDraft ||
    mode !== 'auto' ||
    catalog.some((m) => m.kind === 'video' && m.canGenerate && m.supportsSeedanceDraft)
  const issue = videoModeIssues(inputs, model)[mode]
  return (
    <Popover.Root open={open && writable} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button
          variant="ghost"
          size="sm"
          pressScale={1}
          disabled={!writable || !available}
          aria-label={t.selectMode}
          title={issue ?? t.modeHelp[mode]}
          className={cn(
            'group h-8 shrink-0 gap-1 rounded-lg px-1.5 text-sm font-normal hover:bg-surface-hover disabled:opacity-100 data-[state=open]:bg-surface-hover',
            issue ? 'text-warning' : 'text-foreground',
          )}
        >
          <Icon size={15} />
          {label}
          {available && (
            <ChevronDown
              size={12}
              className="text-muted-foreground group-data-[state=open]:rotate-180"
            />
          )}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          cornerRadius="menu"
          side="top"
          align="start"
          sideOffset={6}
          collisionPadding={12}
          updatePositionStrategy="always"
          data-canvas-controls
          aria-label={t.selectMode}
          className="nodrag nowheel nopan z-[1200] max-h-[min(430px,var(--radix-popover-content-available-height))] w-72 max-w-[calc(100vw-24px)] overflow-y-auto border border-border bg-popover p-1.5 text-popover-foreground shadow-panel"
          onKeyDown={(event) => event.stopPropagation()}
        >
          <VideoOptions node={node} inputs={inputs} onChoose={() => setOpen(false)} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

export function VideoOptions({ node, inputs, onChoose }: VideoProps & { onChoose?: () => void }) {
  const editor = useCanvasEditor()
  const writable = useCanvasNodeWritable(node.id)
  const { catalog } = useCanvasModels(editor)
  const model = catalog.find((m) => m.id === node.data.generation?.modelId)
  const compatibleModel = catalog.find(
    (m) => m.kind === 'video' && m.supportsSeedanceDraft && m.canGenerate,
  )
  const mode = node.data.authoring?.videoMode ?? 'auto'
  const video = inputs.find((input) => input.type === 'video')
  const issues = videoModeIssues(inputs, model)
  const suggested = suggestedVideoMode(inputs, issues)
  const automatic = automaticVideoLabel(inputs, model)
  function choose(value: VideoMode) {
    if (!writable || issues[value]) return
    onChoose?.()
    // Re-applying edit after replacing the source refreshes its fixed duration.
    if (mode === value && value !== 'edit') return
    const token = editor.commands.beginHistory()
    try {
      if (mode !== value) editor.commands.setAuthoring(node.id, { videoMode: value })
      const param = (key: string, v: string | number | boolean) =>
        editor.commands.setParameter(node.id, key, v)
      if (value === 'frames' || value === 'edit') param('ratio', 'adaptive')
      if (value === 'draft') param('resolution', '480p')
      if (value === 'edit' && video?.data.result?.contentType === 'video/mp4')
        param('duration', Math.ceil((video.data.result.durationMs ?? 0) / 1000))
      if (value === 'final') {
        param('resolution', '1080p')
        for (const k of ['duration', 'audio', 'ratio']) {
          const v = video?.data.generation?.parameters[k]
          if (v !== undefined) param(k, v)
        }
        if (!node.data.prompt) editor.commands.edit(node.id, video?.data.prompt || t.finalPrompt)
      }
    } finally {
      editor.commands.endHistory(token)
    }
  }

  return (
    <div role="group" aria-label={t.modeLabel} className="nodrag nopan grid gap-0.5">
      {modes
        .filter(
          (value) =>
            compatibleModel || model?.supportsSeedanceDraft || value === 'auto' || value === mode,
        )
        .sort((a, b) => {
          const rank = (key: VideoMode) => (key === 'auto' ? 0 : key === suggested ? 1 : 2)
          return rank(a) - rank(b)
        })
        .map((value) => {
          const issue =
            value !== 'auto' && !model?.supportsSeedanceDraft && compatibleModel
              ? t.selectModel(compatibleModel.name)
              : issues[value]
          const blocked = !writable || !!issue
          const Icon = icons[value]
          return (
            <Tooltip key={value} content={issue ?? t.modeHelp[value]} delay={160}>
              <Button
                variant="ghost"
                size="sm"
                pressScale={1}
                aria-pressed={mode === value}
                aria-disabled={blocked}
                aria-description={issue}
                onClick={() => choose(value)}
                className={cn(
                  'h-9 w-full justify-start gap-2 rounded-[var(--radius-control)] px-2 text-sm font-normal hover:bg-surface-hover aria-pressed:bg-accent aria-pressed:text-foreground',
                  blocked && 'cursor-not-allowed opacity-50',
                )}
              >
                <Icon size={15} />
                {value === 'auto' && onChoose && automatic !== t.modes.auto
                  ? t.automatic(automatic)
                  : t.modes[value]}
                {onChoose && mode === 'auto' && suggested === 'edit' && value === suggested && (
                  <span className="ml-auto text-xs text-soft">{t.suggested}</span>
                )}
                {mode === value && <Check size={14} className="ml-auto" />}
              </Button>
            </Tooltip>
          )
        })}
    </div>
  )
}

export function VideoModeStatus({ node, inputs }: VideoProps) {
  const editor = useCanvasEditor()
  const writable = useCanvasNodeWritable(node.id)
  const { catalog } = useCanvasModels(editor)
  const model = catalog.find((m) => m.id === node.data.generation?.modelId)
  const [error, setError] = useState('')
  const count = node.data.authoring?.videoCount ?? 1
  const mode = node.data.authoring?.videoMode ?? 'auto'
  const audio = inputs.find((input) => input.type === 'audio')
  const issues = videoModeIssues(inputs, model)
  if (
    !issues[mode] &&
    !audio &&
    count === 1 &&
    !error &&
    mode !== 'final' &&
    !(mode === 'draft' && node.data.result)
  )
    return null
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
      {count > 1 && <NodeHistoryButton nodeId={node.id} name={node.name} kind="video" />}
      {model?.supportsSeedanceDraft && node.data.result && mode === 'draft' && (
        <Button
          variant="ghost"
          size="sm"
          className="h-6 px-2 text-xs"
          disabled={!writable}
          onClick={() => {
            try {
              const target = editor.commands.add(
                'video',
                { x: node.position.x + (node.size?.width ?? 400) + 120, y: node.position.y },
                node.id,
              )
              if (!target) return
              editor.commands.setModel(target, model.id)
              editor.commands.setAuthoring(target, { videoMode: 'final' })
              editor.commands.setParameter(target, 'resolution', '1080p')
              for (const key of ['duration', 'ratio', 'audio']) {
                const value = node.data.generation?.parameters[key]
                if (value !== undefined) editor.commands.setParameter(target, key, value)
              }
              editor.commands.edit(target, node.data.prompt || t.finalPrompt)
            } catch (e) {
              setError(e instanceof Error ? e.message : t.finalFailed)
            }
          }}
        >
          {t.createFinal}
        </Button>
      )}
      {issues[mode] ? (
        <p role="status" className="text-warning">
          {issues[mode]}
        </p>
      ) : (
        mode === 'final' && (
          <p>
            {t.draftIssue}。{t.modeHelp.final}。
          </p>
        )
      )}
      {audio && (
        <span className="inline-flex max-w-full items-center gap-1.5">
          <Music2 size={13} />
          <span className="truncate">
            {t.audio} · {audio.name}
          </span>
        </span>
      )}
      {count > 1 && <p>{t.countHint}</p>}
      {error && <FormError>{error}</FormError>}
    </div>
  )
}

export function VideoCountControl({ node }: { node: CanvasNode }) {
  const editor = useCanvasEditor()
  const writable = useCanvasNodeWritable(node.id)
  const count = node.data.authoring?.videoCount ?? 1
  return (
    <div role="group" aria-label={t.countLabel} className="grid gap-2">
      <span className="text-soft">{t.count}</span>
      <div className="grid grid-cols-4 gap-2">
        {Array.from({ length: 8 }, (_, index) => index + 1).map((n) => (
          <Button
            key={n}
            variant="ghost"
            size="sm"
            pressScale={1}
            className="border border-line px-1 font-normal text-soft hover:bg-surface-hover aria-pressed:border-selection aria-pressed:bg-accent aria-pressed:text-foreground"
            disabled={!writable}
            aria-pressed={n === count}
            onClick={() => {
              if (n !== count) editor.commands.setAuthoring(node.id, { videoCount: n })
            }}
          >
            {t.countValue(n)}
          </Button>
        ))}
      </div>
    </div>
  )
}
