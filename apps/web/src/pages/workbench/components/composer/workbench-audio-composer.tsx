import { Spinner } from '@openmera/ui/components/ui/spinner'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { SlidersHorizontal } from 'lucide-react'
import { ToolModelPicker } from '@openmera/ui/components/platform/tool-model-picker'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import * as Popover from '@openmera/ui/components/ui/beui/popover'
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
} from '@openmera/ui/components/ui/beui/select'
import { FormError } from '@openmera/ui/components/ui/form-error'
import { selectModel, type GenerationSettings } from '@openmera/client/lib/models/parameters'
import { ParameterControl } from '@/pages/canvas/components/parameter-control'
import { getImageToolModels } from '@/lib/image-tool/services/image-tool'
import { prepareToolCanvas } from '@/services/api/tool-canvas'
import type { SavedNode } from '@/types/canvas'

type AudioMode = 'music' | 'tts' | 'soundEffect'
const labels = { music: '音乐', tts: '语音', soundEffect: '音效' }
const placeholders = {
  music: '描述音乐风格、乐器和氛围',
  tts: '输入台词，描述你想要的声音',
  soundEffect: '描述声音、环境与节奏',
}

export function WorkbenchAudioComposer({
  mode,
  scopeId,
  writable,
  modePicker,
  active = true,
  onBusyChange,
  onDirtyChange,
  onOpenCanvas,
}: {
  mode: 'music' | 'audio'
  scopeId: string
  writable: boolean
  modePicker: ReactNode
  active?: boolean
  onBusyChange?: (value: boolean) => void
  onDirtyChange?: (value: boolean) => void
  onOpenCanvas: (id: string, node: string) => Promise<void>
}) {
  const [audioMode, setAudioMode] = useState<'tts' | 'soundEffect'>('tts')
  const kind = mode === 'music' ? 'music' : audioMode
  const [prompts, setPrompts] = useState<Partial<Record<AudioMode, string>>>({})
  const [choices, setChoices] = useState<Partial<Record<AudioMode, GenerationSettings>>>({})
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const lock = useRef(false)
  const attempt = useRef<{ key: string; open: ReturnType<typeof prepareToolCanvas> } | undefined>(
    undefined,
  )
  const catalog = useQuery({
    queryKey: ['workbench-audio-models'],
    queryFn: ({ signal }) => getImageToolModels(signal),
    staleTime: 30000,
    enabled: active,
    retry: false,
  })
  const models = useMemo(
    () =>
      (catalog.data?.models ?? []).filter(
        (m) => m.kind === 'audio' && m.audioMode === kind && m.canGenerate,
      ),
    [catalog.data, kind],
  )
  const chosen = choices[kind]
  const settings = useMemo(
    () => chosen ?? (models[0] ? selectModel(undefined, models[0]) : undefined),
    [chosen, models],
  )
  const model = models.find((m) => m.id === settings?.modelId)
  const prompt = prompts[kind] ?? ''
  const locked = busy || !writable
  const dirty =
    Object.values(prompts).some(Boolean) ||
    Object.values(choices).some(Boolean) ||
    audioMode !== 'tts'
  useEffect(() => {
    onBusyChange?.(busy)
  }, [busy, onBusyChange])
  useEffect(() => {
    onDirtyChange?.(dirty)
  }, [dirty, onDirtyChange])
  function choose(value: GenerationSettings) {
    setChoices((old) => ({ ...old, [kind]: value }))
  }
  async function openCanvas() {
    if (lock.current || locked || !prompt.trim()) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      const data: SavedNode['data'] = {
        text: '',
        prompt: prompt.trim(),
        audio: { mode: kind, drafts: {} },
        generation: settings,
      }
      const key = JSON.stringify([scopeId, data])
      if (attempt.current?.key !== key) {
        const node: SavedNode = {
          id: crypto.randomUUID(),
          name: labels[kind],
          type: 'audio',
          schemaVersion: 1,
          position: { x: 80, y: 100 },
          size: { width: 350, height: 132 },
          zIndex: 0,
          data,
        }
        attempt.current = {
          key,
          open: prepareToolCanvas(
            scopeId,
            Array.from(prompt.trim().split('\n')[0]).slice(0, 48).join(''),
            node,
            (saved) =>
              saved.type === 'audio' &&
              saved.data.audio?.mode === kind &&
              saved.data.prompt === data.prompt,
          ),
        }
      }
      const { canvasId, nodeId } = await attempt.current.open()
      await onOpenCanvas(canvasId, nodeId)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '画布创建失败')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  return (
    <section
      aria-label={mode === 'music' ? '音乐创作面板' : '音频创作面板'}
      className="grid min-h-[158px] min-w-0 grid-cols-1 gap-3 rounded-3xl border border-line bg-[#1c1c1c] p-4 focus-within:border-border-strong light:bg-field"
    >
      <textarea
        value={prompt}
        onChange={(e) => setPrompts((old) => ({ ...old, [kind]: e.target.value }))}
        placeholder={placeholders[kind]}
        aria-label={labels[kind] + '创作要求'}
        disabled={locked}
        maxLength={100000}
        className="min-h-[64px] min-w-0 resize-none bg-transparent px-1 text-sm leading-6 outline-none placeholder:text-placeholder"
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault()
            void openCanvas()
          }
        }}
      />
      <div className="flex min-w-0 flex-wrap items-center gap-1 self-end">
        {modePicker}
        {mode === 'audio' && (
          <Select
            value={audioMode}
            disabled={locked}
            onValueChange={(value) => {
              if (value === audioMode || (value !== 'tts' && value !== 'soundEffect')) return
              setPrompts({})
              setChoices({})
              setAudioMode(value)
            }}
          >
            <SelectTrigger
              aria-label="音频模式"
              className="h-8 w-20 border-transparent bg-transparent"
            >
              {labels[audioMode]}
            </SelectTrigger>
            <SelectContent>
              {(['tts', 'soundEffect'] as const).map((v) => (
                <SelectItem key={v} value={v} label={labels[v]}>
                  {labels[v]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {model && settings && model.fields.length > 0 && (
          <Popover.Root>
            <Popover.Trigger asChild>
              <Button size="sm" variant="ghost" disabled={locked}>
                <SlidersHorizontal className="size-3.5" />
                参数
              </Button>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                sideOffset={6}
                className="z-50 grid max-h-[55dvh] w-72 max-w-[95vw] gap-3 overflow-y-auto rounded-3xl border border-line bg-popover p-4 shadow-panel"
              >
                {model.fields.map((field) => (
                  <ParameterControl
                    key={field.key}
                    field={field}
                    value={settings.parameters[field.key]}
                    onBegin={() => {}}
                    onEnd={() => {}}
                    change={(value) =>
                      choose({
                        ...settings,
                        parameters: { ...settings.parameters, [field.key]: value },
                      })
                    }
                  />
                ))}
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        )}
        <div className="ml-auto max-w-44 min-w-0">
          <ToolModelPicker
            kind="audio"
            models={models}
            model={model}
            compact
            disabled={!models.length || locked}
            onSelect={(m) => choose(selectModel(settings, m))}
          />
        </div>
        <Button
          size="sm"
          variant="generate"
          disabled={locked || !prompt.trim()}
          onClick={() => void openCanvas()}
        >
          {busy && <Spinner aria-hidden />}在画布中创作
        </Button>
      </div>
      <FormError>{error || catalog.error?.message}</FormError>
      {catalog.isError && (
        <Button variant="ghost" size="sm" onClick={() => void catalog.refetch()}>
          重新读取模型
        </Button>
      )}
    </section>
  )
}
