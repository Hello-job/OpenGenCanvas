import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectValue,
  SelectItem,
  TooltipLabel,
  Textarea,
} from './ui'
import { Image as ImageIcon, Video, Minus, Plus } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { ModelSelectItem } from '@opengencanvas/ui/components/platform/tool-model-picker'
import { useI18n } from './labels'
import type { EditorSession } from './use-editor-session'

export function GenerationBar({ generation }: Pick<EditorSession, 'generation'>) {
  const { t } = useI18n()
  const {
    count,
    generationMode,
    setGenerationMode,
    videoModels,
    videoModel,
    setVideoModel,
    durations,
    duration,
    setDuration,
    maxCount,
    handleGenerate,
    prompt,
    setCount,
    setPrompt,
    loading,
  } = generation
  const switchLabel = t(
    generationMode === 'image'
      ? 'canvas.imageEditor.switchVideo'
      : 'canvas.imageEditor.switchImage',
  )
  const promptLabel = t(
    generationMode === 'video' ? 'canvas.imageEditor.videoPrompt' : 'canvas.imageEditor.prompt',
  )
  return (
    <div
      data-pan-ignore="true"
      data-slot="image-editor-generation"
      className="pointer-events-auto grid w-full max-w-[46rem] grid-cols-[auto_1fr_auto_auto] items-center gap-2 rounded-dialog border border-[var(--color-line)] bg-[var(--color-popover)] p-1 text-foreground sm:flex"
    >
      {videoModels.length > 0 && (
        <TooltipLabel content={switchLabel}>
          <Button
            variant="outline"
            size="icon"
            className="col-start-1 shrink-0 text-[var(--color-foreground)]"
            aria-label={switchLabel}
            onClick={() => {
              setGenerationMode(generationMode === 'image' ? 'video' : 'image')
              setCount(1)
            }}
          >
            {generationMode === 'image' ? <ImageIcon size={14} /> : <Video size={14} />}
          </Button>
        </TooltipLabel>
      )}

      <Textarea
        rows={1}
        value={prompt}
        onChange={(event) => setPrompt(event.target.value)}
        aria-label={promptLabel}
        placeholder={promptLabel}
        className="col-span-full row-start-1 h-8 min-h-0 flex-1 resize-none border-0 bg-transparent px-2 py-1.5 text-sm leading-5 shadow-none"
      />
      {generationMode === 'video' && (
        <div className="col-span-full row-start-2 flex min-w-0 items-center gap-2 min-[520px]:col-span-1 min-[520px]:col-start-2 sm:shrink-0">
          <Select
            value={videoModel}
            onValueChange={(id) => {
              setVideoModel(id)
              setCount(1)
              setDuration(0)
            }}
          >
            <SelectTrigger
              aria-label={t('canvas.imageEditor.videoModel')}
              className="h-8 w-auto max-w-44 min-w-0 flex-1 sm:max-w-40"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {videoModels.map((option) => (
                <ModelSelectItem key={option.item.id} option={option} />
              ))}
            </SelectContent>
          </Select>
          {durations.length > 0 && (
            <Select value={String(duration)} onValueChange={(v) => setDuration(Number(v))}>
              <SelectTrigger
                aria-label={t('canvas.imageEditor.duration')}
                className="h-8 w-auto shrink-0"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {durations.map((value) => (
                  <SelectItem key={value} value={String(value)}>
                    {value}s
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      )}
      <div
        role="group"
        aria-label={t('canvas.imageEditor.count')}
        className="col-start-3 flex h-8 shrink-0 items-center rounded-control border border-[var(--color-line)]"
      >
        <Button
          size="icon"
          variant="ghost"
          className="h-8 w-8 text-[var(--color-foreground)]"
          disabled={count <= 1}
          aria-label={t('canvas.imageEditor.fewer')}
          onClick={() => setCount(count / 2)}
        >
          <Minus size={14} />
        </Button>
        <TooltipLabel content={t('canvas.imageEditor.count')}>
          <Button
            size="sm"
            variant="ghost"
            aria-label={t('canvas.imageEditor.count')}
            className="h-8 min-w-6 px-1 text-foreground tabular-nums"
            onClick={() => setCount(count >= maxCount ? 1 : count * 2)}
          >
            {count}
          </Button>
        </TooltipLabel>
        <Button
          size="icon"
          variant="ghost"
          className="h-8 w-8 text-[var(--color-foreground)]"
          disabled={count >= maxCount}
          aria-label={t('canvas.imageEditor.more')}
          onClick={() => setCount(count * 2)}
        >
          <Plus size={14} />
        </Button>
      </div>
      <Button
        disabled={loading || !prompt.trim()}
        className="col-start-4 h-8 shrink-0 px-3 text-sm whitespace-nowrap"
        onClick={() => void handleGenerate()}
      >
        {t('canvas.imageEditor.generate')}
      </Button>
    </div>
  )
}
