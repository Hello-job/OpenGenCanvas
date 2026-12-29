import { useState, type ReactNode } from 'react'
import { Check, SlidersHorizontal, Settings2 } from 'lucide-react'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import type { ModelTemplate } from '@opengencanvas/client/lib/models/parameters'
import { validValue } from '@opengencanvas/client/lib/models/parameters'
import type { AgentMediaOptions } from '@opengencanvas/client/types/agent'
import { defaultAgentMedia } from '@/pages/agent/utils/media-selection'
import { CreationDialog } from '@/components/platform/creation-dialog'
import { cn } from '@opengencanvas/ui/lib/utils'

export function HomeGenerationPreference({
  models,
  media,
  disabled,
  onChange,
  children,
}: {
  models: ModelTemplate[]
  media: AgentMediaOptions
  disabled: boolean
  onChange: (v: AgentMediaOptions) => void
  children: ReactNode
}) {
  const [open, setOpen] = useState(false),
    [advanced, setAdvanced] = useState(false)
  const active =
    media.imageModels?.length && !media.videoModels?.length
      ? '图片'
      : media.videoModels?.length && !media.imageModels?.length
        ? '视频'
        : '自动'
  const selected = media.imageModels ?? []
  const fields = selected.map((s) =>
    models
      .find((m) => m.id === s.id && m.revision === s.revision)
      ?.fields.find((f) => f.key === 'ratio'),
  )
  const source = fields[0]
  const ratios =
    source?.kind === 'choices'
      ? source.options
          .map((option) => option.value)
          .filter(
            (v): v is string => typeof v === 'string' && fields.every((f) => f && validValue(f, v)),
          )
      : []
  function choose(kind: string) {
    const defaults = defaultAgentMedia(
      { ...media, imageModels: undefined, videoModels: undefined },
      models,
    )
    onChange({
      ...media,
      image: undefined,
      video: undefined,
      imageModels:
        kind === '视频' ? [] : media.imageModels?.length ? media.imageModels : defaults.imageModels,
      videoModels:
        kind === '图片' ? [] : media.videoModels?.length ? media.videoModels : defaults.videoModels,
    })
  }
  return (
    <>
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger asChild>
          <Button
            variant="ghost"
            size="sm"
            disabled={disabled}
            aria-label={'生成偏好：' + active}
            className="shrink-0 gap-1 px-2"
          >
            <SlidersHorizontal className="size-3.5" />
            {active}
          </Button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            sideOffset={6}
            align="start"
            className="z-[100] grid w-72 max-w-[92vw] gap-3 rounded-2xl border border-line bg-popover p-3 shadow-panel"
          >
            <h3 className="font-medium">生成偏好</h3>
            <div className="flex gap-1">
              {['自动', '图片', '视频'].map((kind) => (
                <Button
                  key={kind}
                  variant="ghost"
                  size="sm"
                  aria-pressed={active === kind}
                  disabled={
                    disabled ||
                    (kind !== '自动' &&
                      !models.some(
                        (m) => m.canGenerate && m.kind === (kind === '图片' ? 'image' : 'video'),
                      ))
                  }
                  className={cn(active === kind && 'bg-secondary')}
                  onClick={() => choose(kind)}
                >
                  {kind}
                  {active === kind && <Check className="size-3.5" />}
                </Button>
              ))}
            </div>
            {ratios.length > 0 && (
              <fieldset>
                <legend className="mb-1">画面比例</legend>
                <div className="flex flex-wrap gap-1">
                  {ratios.map((value) => (
                    <Button
                      key={value}
                      size="sm"
                      variant="ghost"
                      aria-pressed={selected.every((s) => s.imageParameters?.ratio === value)}
                      className={cn(
                        selected.every((s) => s.imageParameters?.ratio === value) && 'bg-secondary',
                      )}
                      onClick={() =>
                        onChange({
                          ...media,
                          imageModels: selected.map((s) => ({
                            ...s,
                            imageParameters: { ...s.imageParameters, ratio: value },
                          })),
                        })
                      }
                    >
                      {value}
                    </Button>
                  ))}
                </div>
              </fieldset>
            )}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setOpen(false)
                setAdvanced(true)
              }}
            >
              <Settings2 className="size-3.5" />
              更多设置
            </Button>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      <CreationDialog title="执行设置" open={advanced} onOpenChange={setAdvanced}>
        {children}
      </CreationDialog>
    </>
  )
}
