import { GenerationCredits } from '@/components/credits/generation-credits'
import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { Sparkles, X } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from '@opengencanvas/ui/components/ui/beui/select'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import {
  type GenerationSettings,
  type ModelTemplate,
  type ParameterValue,
} from '@opengencanvas/client/lib/models/parameters'
import { ToolModelPicker } from '@opengencanvas/ui/components/platform/tool-model-picker'
import { ToolParameter } from '@opengencanvas/ui/components/platform/tool-parameter'
import { ToolTabs } from '@/components/platform/tool-tabs'
import type { ReactNode } from 'react'

export function ImageGeneratorForm({
  models,
  model,
  settings,
  prompt,
  count,
  disabled,
  generating,
  canGenerate,
  issue,
  error,
  cost,
  estimatedCredits,
  references,
  recovery,
  onModel,
  onParameter,
  onPrompt,
  onCount,
  onGenerate,
  onRefreshModel,
}: {
  models: ModelTemplate[]
  model?: ModelTemplate
  settings?: GenerationSettings
  prompt: string
  count: number
  disabled: boolean
  generating: boolean
  canGenerate: boolean
  issue: string
  error: string
  cost: string
  estimatedCredits: string
  references: ReactNode
  recovery: ReactNode
  onModel: (model: ModelTemplate) => void
  onParameter: (key: string, value: ParameterValue) => void
  onPrompt: (value: string) => void
  onCount: (count: number) => void
  onGenerate: () => void
  onRefreshModel: () => void
}) {
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        if (canGenerate) onGenerate()
      }}
      className="flex flex-col gap-4 p-4 text-sm"
    >
      <ToolTabs active="image" />
      <div className="flex min-h-10 items-center gap-2">
        <h1 className="font-medium">图片生成器</h1>
      </div>
      <section className="space-y-2" aria-label="模型">
        <span className="block text-muted-foreground">模型</span>
        <ToolModelPicker
          models={models}
          model={model}
          disabled={disabled || generating}
          onSelect={onModel}
        />
        {issue.includes('模型配置已更新') && (
          <Button type="button" variant="ghost" disabled={disabled} onClick={onRefreshModel}>
            使用当前配置
          </Button>
        )}
      </section>
      {references}
      <section className="space-y-2">
        <label htmlFor="image-tool-prompt" className="block text-muted-foreground">
          提示词
        </label>
        <div className="overflow-hidden rounded-[var(--radius-composer)] border border-border bg-field focus-within:border-border-strong">
          <textarea
            id="image-tool-prompt"
            value={prompt}
            onChange={(event) => onPrompt(event.target.value)}
            disabled={disabled}
            placeholder="描述你想生成的图片"
            rows={4}
            className="block min-h-28 w-full resize-y bg-transparent p-3 leading-6 outline-none placeholder:text-muted-foreground focus-visible:outline-none"
          />
          <div className="flex h-8 items-center justify-end px-2">
            <IconButton
              aria-label="清空提示词"
              disabled={disabled || !prompt}
              onClick={() => onPrompt('')}
            >
              <X />
            </IconButton>
          </div>
        </div>
      </section>
      <div className="flex flex-wrap gap-2">
        <Select
          value={String(count)}
          disabled={disabled || generating}
          onValueChange={(value) => onCount(Number(value))}
        >
          <SelectTrigger
            aria-label="生成张数"
            className="h-9 w-auto min-w-20 border-transparent bg-surface"
          >
            {count} 张
          </SelectTrigger>
          <SelectContent>
            {[1, 2, 3, 4].map((value) => (
              <SelectItem key={value} value={String(value)} label={`${value} 张`}>
                {value} 张
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {model?.fields.map((field) => (
          <ToolParameter
            key={field.key}
            field={field}
            value={settings?.parameters[field.key]}
            disabled={disabled || generating}
            onChange={(value) => onParameter(field.key, value)}
          />
        ))}
      </div>
      {(prompt.trim() || model) && (
        <FormError>{issue && (prompt.trim() || !issue.includes('提示词')) ? issue : ''}</FormError>
      )}
      <FormError>{error}</FormError>
      {recovery}
      <div className="flex items-center gap-2">
        <GenerationCredits amount={estimatedCredits} description={cost} />
        <Tooltip content={canGenerate ? '生成图片' : issue || '当前无法生成'}>
          <Button
            type="submit"
            variant="generate"
            disabled={!canGenerate}
            className="min-w-0 flex-1 px-4"
          >
            {generating ? <Spinner aria-hidden /> : <Sparkles className="size-3.5" />}
            {generating ? '提交中' : '生成'}
          </Button>
        </Tooltip>
      </div>
    </form>
  )
}
