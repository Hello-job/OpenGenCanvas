import { GenerationCredits } from '@/components/credits/generation-credits'
import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { useState, type ReactNode } from 'react'
import { CircleHelp, Expand, Sparkles, X } from 'lucide-react'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { ToolTabs } from '@/components/platform/tool-tabs'
import { ToolModelPicker } from '@opengencanvas/ui/components/platform/tool-model-picker'
import { VideoToolParameters } from '@/components/media/generation/video-parameters'
import type {
  GenerationSettings,
  ModelTemplate,
  ParameterValue,
} from '@opengencanvas/client/lib/models/parameters'

export function VideoGeneratorForm({
  workflowTitle,
  models,
  model,
  settings,
  fields,
  prompt,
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
  onGenerate,
  onRefreshModel,
  onHelp,
}: {
  workflowTitle?: string
  models: ModelTemplate[]
  model?: ModelTemplate
  settings?: GenerationSettings
  fields: ModelTemplate['fields']
  prompt: string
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
  onGenerate: () => void
  onRefreshModel: () => void
  onHelp: () => void
}) {
  const [editor, setEditor] = useState(false)
  const modelPicker = (
    <section className="space-y-2" aria-label="模型">
      {!workflowTitle && <span className="block text-muted-foreground">模型</span>}
      <ToolModelPicker
        compact={!!workflowTitle}
        kind="video"
        models={models}
        model={model}
        disabled={disabled || generating}
        onSelect={onModel}
      />
      {issue.includes('模型配置已更新') && (
        <Button
          type="button"
          variant="ghost"
          disabled={disabled || generating}
          onClick={onRefreshModel}
        >
          使用当前配置
        </Button>
      )}
    </section>
  )
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        if (canGenerate) onGenerate()
      }}
      className="flex h-full min-h-0 flex-col text-sm"
    >
      <div className="flex min-h-0 flex-1 [scrollbar-width:thin] flex-col gap-4 overflow-y-auto p-4 pb-0">
        {!workflowTitle && (
          <div className="hidden md:block">
            <ToolTabs active="video" />
          </div>
        )}
        {!workflowTitle && (
          <div className="flex min-h-10 shrink-0 items-center">
            <div className="flex w-full items-center gap-1">
              <h1 className="font-medium">视频生成器</h1>
              <Tooltip content="帮助">
                <IconButton aria-label="视频生成器帮助" onClick={onHelp}>
                  <CircleHelp />
                </IconButton>
              </Tooltip>
            </div>
          </div>
        )}
        {workflowTitle && references}
        {!workflowTitle && modelPicker}
        {!workflowTitle && references}
        <section className="flex min-h-48 flex-1 flex-col gap-2">
          <label htmlFor="video-tool-prompt" className="text-muted-foreground">
            {workflowTitle === '视频复刻'
              ? '补充要求'
              : workflowTitle === '视频编辑'
                ? '修改要求'
                : '提示词'}
          </label>
          <div className="flex min-h-40 flex-1 flex-col overflow-hidden rounded-[var(--radius-composer)] border border-border bg-field focus-within:border-border-strong">
            <textarea
              id="video-tool-prompt"
              value={prompt}
              onChange={(event) => onPrompt(event.target.value)}
              disabled={disabled || generating}
              placeholder={
                workflowTitle === '视频复刻'
                  ? '补充要求（选填）'
                  : workflowTitle === '视频编辑'
                    ? '描述标记位置需要怎样修改'
                    : '描述你的视频'
              }
              rows={5}
              className="block min-h-28 w-full flex-1 resize-y bg-transparent p-3 leading-6 outline-none placeholder:text-muted-foreground focus-visible:outline-none"
            />
            <div className="flex h-9 shrink-0 items-center justify-end px-2">
              <IconButton
                aria-label="提示词编辑器"
                disabled={disabled || generating}
                onClick={() => setEditor(true)}
              >
                <Expand />
              </IconButton>
              <IconButton
                aria-label="清空提示词"
                disabled={disabled || generating || !prompt}
                onClick={() => onPrompt('')}
              >
                <X />
              </IconButton>
            </div>
          </div>
        </section>
      </div>
      <div className="flex shrink-0 flex-col gap-3 p-4 pt-4">
        {workflowTitle && modelPicker}
        <VideoToolParameters
          fields={fields}
          settings={settings}
          disabled={disabled || generating}
          onChange={onParameter}
        />
        <FormError>
          {!workflowTitle && issue && (prompt.trim() || !issue.includes('提示词')) ? issue : ''}
        </FormError>
        <FormError>{error}</FormError>
        {recovery}
        <div className="flex items-center gap-2">
          <GenerationCredits amount={estimatedCredits} description={cost} />
          <Tooltip content={canGenerate ? '生成视频' : issue || '当前无法生成'}>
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
      </div>
      <Dialog.Root open={editor} onOpenChange={setEditor}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
          <Dialog.Content
            aria-describedby={undefined}
            className="fixed inset-x-3 top-[12vh] z-50 mx-auto flex max-h-[76vh] max-w-2xl flex-col gap-4 rounded-[var(--radius-dialog)] border border-border bg-popover p-6 text-sm text-foreground"
          >
            <div className="flex items-center justify-between">
              <Dialog.Title>提示词</Dialog.Title>
              <Dialog.Close asChild>
                <IconButton aria-label="关闭提示词编辑器">
                  <X />
                </IconButton>
              </Dialog.Close>
            </div>
            <textarea
              aria-label="编辑提示词"
              value={prompt}
              disabled={disabled || generating}
              onChange={(event) => onPrompt(event.target.value)}
              rows={12}
              className="min-h-0 resize-y rounded-[var(--radius-content)] border border-border bg-field p-3 leading-6 outline-none focus:border-border-strong focus-visible:outline-none"
            />
            <Dialog.Close asChild>
              <Button type="button" variant="secondary" className="self-end">
                完成
              </Button>
            </Dialog.Close>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </form>
  )
}
