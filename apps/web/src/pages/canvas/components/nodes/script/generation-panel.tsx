import { ModelSelectItem } from '@openmera/ui/components/platform/tool-model-picker'
import {
  modelChoices,
  selectModel,
  type ParameterValue,
} from '@openmera/client/lib/models/parameters'
import { Alert } from '@openmera/ui/components/ui/alert'
import { ModelIcon } from '@openmera/ui/components/icons/model-icon'
import { useRef, useState } from 'react'
import { scriptInputMention } from '@/pages/canvas/editor/script/inputs'
import {
  ArrowUp,
  X,
  Palette,
  Zap,
  Camera,
  SlidersHorizontal,
  Maximize2,
  Minimize2,
  Languages,
} from 'lucide-react'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import { IconButton } from '@openmera/ui/components/ui/button'
import { ConfirmationDialog } from '@openmera/ui/components/ui/confirmation-dialog'
import { Checkbox } from '@openmera/ui/components/ui/beui/checkbox'
import { ScriptOutputOptions } from './output-options'
import { scriptOutputEligibility } from '@/pages/canvas/editor/script/output-options'
import * as Popover from '@openmera/ui/components/ui/beui/popover'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from '@openmera/ui/components/ui/beui/select'
import { Tooltip } from '@openmera/ui/components/ui/beui/tooltip'
import { ModelControls } from '@/pages/canvas/components/model-controls'
import { agentRunActive, agentStatus } from '@/pages/agent'
import type { ScriptNodeController } from '@/pages/canvas/hooks/use-script-node'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import { scriptFieldClass } from '@/constants/canvas/script'
import { ScriptInputs } from './script-inputs'
import { cn } from '@openmera/ui/lib/utils'

export function ScriptTaskStatus({ controller: c }: { controller: ScriptNodeController }) {
  const run = c.ai.detail.data?.run
  if (!c.doc.draft) return null
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm" role="status">
      <span className="text-muted-foreground">
        {run ? agentStatus(run) : c.ai.detail.isFetching ? '核对任务中…' : '请求待核对'}
      </span>
      {!run && (
        <Button
          size="sm"
          variant="ghost"
          disabled={c.locked}
          onClick={() => void c.ai.submit(true)}
        >
          恢复原请求
        </Button>
      )}
      {run?.status === 'succeeded' && (
        <Button
          size="sm"
          variant="ghost"
          disabled={c.locked || c.doc.revision !== c.doc.draft.baseRevision}
          onClick={() => void c.complete()}
        >
          更新脚本
        </Button>
      )}
      {(run || c.ai.rejected) && (
        <Button
          size="sm"
          variant="ghost"
          disabled={c.locked}
          onClick={() => void c.ai.requestClear()}
        >
          {run && agentRunActive(run) ? '停止生成' : '清除请求'}
        </Button>
      )}
      {run && (
        <a
          className="min-h-8 px-2 py-1 text-muted-foreground underline underline-offset-4"
          href={`/agent?session=${encodeURIComponent(run.sessionId)}`}
          target="_blank"
          rel="noreferrer"
        >
          任务详情
        </a>
      )}
      {c.doc.revision !== c.doc.draft.baseRevision && (
        <span className="text-warning">输入已有修改，结果将保留在任务记录</span>
      )}
    </div>
  )
}
export function ScriptGenerationPanel({ controller: c }: { controller: ScriptNodeController }) {
  const prompt = useRef<HTMLTextAreaElement>(null)
  const [confirmation, setConfirmation] = useState<string | null>(null)
  const [riskAccepted, setRiskAccepted] = useState(false)
  const kind = c.panel === 'video' ? 'video' : 'image'
  const settings = c.settingsFor(kind)
  const model = c.catalog.find((m) => m.id === settings?.modelId)
  const selected = c.shotIds.filter((id) => c.visibleShots.some((s) => s.id === id))
  const checks = scriptOutputEligibility(c.node, c.inputDocument, kind, model, {
    ...c.optionsFor(),
    settings,
    promptMode: 'structured',
  })
  const fingerprint = JSON.stringify([
    c.doc,
    kind,
    c.optionsFor(),
    settings,
    model?.revision,
    checks,
  ])
  const textModel = c.ai.catalog.data?.models.find(
    (m) => m.id === (c.textModel || c.ai.catalog.data?.models[0]?.id),
  )
  const { options, selectedLabel } = modelChoices(c.ai.catalog.data?.models ?? [], textModel)
  const textModelChanged = !!(
    textModel &&
    c.generator.textModelRevision &&
    c.generator.textModelRevision !== textModel.revision
  )
  const modelError =
    c.panel !== 'script' || !c.ai.catalog.data || c.ai.catalog.isError
      ? ''
      : !c.ai.catalog.data.models.length
        ? c.inputState.videoCount && c.inputState.videoUnderstanding === 'native'
          ? '后台尚未启用原生视频模型'
          : '后台尚未启用可用的脚本模型'
        : !c.ai.catalog.data.available
          ? '脚本生成服务尚未就绪'
          : c.textModel && !textModel
            ? '已保存模型不再可用于脚本，请重新选择'
            : ''
  const createOutput = () => {
    if (c.locked || checks.errors.length || !model) return
    if (checks.warnings.length) {
      setConfirmation(fingerprint)
      setRiskAccepted(false)
    } else void c.output(kind, false, 'structured')
  }

  const detached: CanvasNode = {
    ...c.node,
    type: kind,
    data: { text: '', prompt: '', generation: settings },
  }
  const changeModel = (id: string) => {
    const model = c.catalog.find((m) => m.id === id)
    if (model)
      (kind === 'image' ? c.setImageSettings : c.setVideoSettings)(selectModel(undefined, model))
  }
  const changeParameter = (key: string, value: ParameterValue) => {
    if (settings)
      (kind === 'image' ? c.setImageSettings : c.setVideoSettings)({
        ...settings,
        parameters: { ...settings.parameters, [key]: value },
      })
  }
  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- This region only stops its accessible controls and portalled menus from bubbling into canvas shortcuts.
    <section
      aria-label={
        c.panel === 'script' ? '脚本生成器' : kind === 'image' ? '分镜生成器' : '视频生成器'
      }
      data-canvas-controls
      onKeyDown={(event) => {
        // Portalled reference/model menus belong to this editor; their Escape
        // must not also clear the canvas selection and close the generator.
        if (c.panel === 'script') event.stopPropagation()
      }}
      className={cn(
        'nodrag nopan nowheel relative flex w-[min(720px,calc(100vw-24px))] max-w-full flex-col gap-3 rounded-2xl border border-line bg-surface p-3 text-sm shadow-panel',
        c.panel === 'script' && 'w-[min(660px,calc(100vw-24px))] gap-2 bg-field',
      )}
    >
      {c.panel === 'script' ? (
        <>
          <IconButton
            className="absolute top-2 right-2 text-muted-foreground"
            aria-label={c.generator.inputExpanded ? '收起脚本输入' : '展开脚本输入'}
            disabled={c.locked}
            onClick={() => c.setGenerator({ inputExpanded: !c.generator.inputExpanded })}
          >
            {c.generator.inputExpanded ? <Minimize2 /> : <Maximize2 />}
          </IconButton>
          <ScriptInputs
            document={c.inputDocument}
            nodeId={c.node.id}
            disabled={c.locked}
            onAdd={c.addInput}
            onRemove={c.removeInput}
            onReorder={c.reorderInputs}
            onMention={(reference) => {
              const start = prompt.current?.selectionStart ?? c.doc.brief.length
              const end = prompt.current?.selectionEnd ?? start
              c.mentionInput(reference, { start, end })
              requestAnimationFrame(() => {
                prompt.current?.focus()
                const position = start + scriptInputMention(reference).length
                prompt.current?.setSelectionRange(position, position)
              })
            }}
          />
          <textarea
            ref={prompt}
            onKeyDown={(e) => {
              e.stopPropagation()
              if (e.key === 'Escape' && !c.locked) c.setPanel(null)
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault()
                if (
                  c.panel === 'script' &&
                  !c.doc.draft &&
                  !c.locked &&
                  c.inputState.canSubmit &&
                  textModel &&
                  c.ai.catalog.data?.available &&
                  !c.ai.catalog.isError &&
                  !textModelChanged
                )
                  void c.ai.submit(false, 'full', [], c.textModel || undefined)
              }
            }}
            aria-label="脚本创意与要求"
            rows={4}
            style={
              c.generator.inputExpanded
                ? { height: c.generator.inputHeight ?? 320, maxHeight: '50dvh' }
                : undefined
            }
            onPointerUp={() => {
              if (c.generator.inputExpanded && prompt.current && !c.locked)
                c.setGenerator({
                  inputHeight: Math.min(600, Math.max(120, prompt.current.offsetHeight)),
                })
            }}
            maxLength={8000}
            disabled={c.locked}
            className="tiny-scrollbar min-h-24 w-full resize-none border-0 bg-transparent px-1 py-1 text-sm leading-relaxed text-foreground outline-none placeholder:text-muted-foreground focus-visible:outline-none"
            value={c.doc.brief}
            placeholder="描述剧情片段、故事，为你生成分镜脚本"
            onChange={(e) => c.change({ brief: e.target.value })}
          />
          {c.doc.draft && <ScriptTaskStatus controller={c} />}
          {c.inputState.videoCount > 0 && (
            <Select
              value={c.generator.videoUnderstanding ?? 'native'}
              disabled={c.locked || !!c.doc.draft}
              onValueChange={(value) =>
                c.setGenerator({ videoUnderstanding: value as 'native' | 'frames' })
              }
            >
              <SelectTrigger
                aria-label="视频理解方式"
                className="h-8 w-fit border-0 bg-transparent"
              >
                {c.generator.videoUnderstanding === 'frames'
                  ? '抽帧备用 · 仅画面'
                  : '原生视频 · 画面与音轨'}
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="native">原生视频 · 画面与音轨</SelectItem>
                <SelectItem value="frames">抽帧备用 · 仅画面</SelectItem>
              </SelectContent>
            </Select>
          )}
          <div className="flex items-center gap-2">
            <Select
              value={c.textModel || c.ai.catalog.data?.models[0]?.id || ''}
              disabled={c.locked || c.ai.catalog.isError}
              onValueChange={c.setTextModel}
            >
              <SelectTrigger aria-label="脚本模型" className="h-8 max-w-56 border-0 bg-transparent">
                <ModelIcon model={textModel} />
                <span className="truncate">
                  {selectedLabel || (c.textModel ? '已保存模型不可用' : '选择文本模型')}
                </span>
              </SelectTrigger>
              <SelectContent>
                {options.map((option) => (
                  <ModelSelectItem key={option.item.id} option={option} />
                ))}
              </SelectContent>
            </Select>

            <Tooltip content="翻译暂不可用">
              <span className="ml-auto">
                <IconButton aria-label="翻译" disabled>
                  <Languages />
                </IconButton>
              </span>
            </Tooltip>
            <Tooltip content="费用估算尚未接入">
              <span
                className="inline-flex min-h-8 items-center gap-1 text-muted-foreground"
                aria-label="费用估算未接入"
              >
                <Zap className="size-3.5" />—
              </span>
            </Tooltip>
            <IconButton
              aria-label="生成脚本"
              title={
                modelError
                  ? modelError
                  : !c.inputState.canSubmit
                    ? c.inputState.reason
                    : c.doc.draft
                      ? '请先核对当前任务'
                      : '生成脚本'
              }
              className="size-9 rounded-[var(--radius-action)] bg-primary text-primary-foreground hover:bg-primary-hover active:bg-primary-active disabled:bg-secondary disabled:text-muted-foreground"
              disabled={
                c.locked ||
                textModelChanged ||
                !textModel ||
                !!c.doc.draft ||
                !c.inputState.canSubmit ||
                !c.ai.catalog.data?.available ||
                c.ai.catalog.isError
              }
              onClick={() => void c.ai.submit(false, 'full', [], c.textModel || undefined)}
            >
              <ArrowUp />
            </IconButton>
          </div>
          {textModelChanged && (
            <Alert className="flex items-center gap-2">
              模型版本已变更
              <Button
                size="sm"
                variant="ghost"
                disabled={c.locked}
                onClick={() => c.setTextModel(textModel!.id)}
              >
                采用新版本
              </Button>
            </Alert>
          )}
        </>
      ) : (
        <>
          <div className="flex min-h-16 items-start gap-2">
            <Popover.Root>
              <Popover.Trigger asChild>
                <Button
                  aria-label="分镜视觉风格"
                  variant="ghost"
                  className="flex h-16 max-w-48 flex-col items-start justify-center gap-1 border border-line bg-muted px-3"
                >
                  <Palette className="size-3.5" />
                  <span className="max-w-full truncate">{c.style || '风格'}</span>
                </Button>
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Content
                  aria-label="视觉风格"
                  className="z-[160] w-72 rounded-[var(--radius-dialog)] border border-border bg-popover p-3"
                  sideOffset={6}
                >
                  <label className="block space-y-2 text-sm">
                    <span>视觉风格</span>
                    <textarea
                      rows={4}
                      maxLength={2000}
                      value={c.style}
                      disabled={c.locked}
                      className={scriptFieldClass}
                      onChange={(e) => c.setStyle(e.target.value)}
                      placeholder="写入分镜提示词"
                    />
                  </label>
                  <Tooltip content="模型风格、LoRA与模板目录尚未接入">
                    <span className="mt-2 block text-sm text-muted-foreground">
                      模型风格与 LoRA · 未接入
                    </span>
                  </Tooltip>
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <IconButton
              aria-label="退出镜头选择"
              disabled={c.locked}
              onClick={() => c.setPanel(null)}
            >
              <X />
            </IconButton>
            <ModelControls
              modelKind={kind}
              node={detached}
              store={c.editor}
              onModelChange={changeModel}
              onParameterChange={changeParameter}
              disabled={c.locked}
              allowedModelIds={c.modelsFor(kind).map((item) => item.id)}
              portalZIndex={1600}
            />
            <Popover.Root>
              <Popover.Trigger asChild>
                <IconButton aria-label="逐镜输出选项" disabled={c.locked}>
                  <SlidersHorizontal />
                </IconButton>
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Content
                  aria-label="逐镜输出选项"
                  sideOffset={8}
                  className="z-[1600] max-h-[60dvh] w-80 max-w-[calc(100vw-24px)] overflow-auto rounded-[var(--radius-dialog)] border border-border bg-popover p-3 text-sm"
                >
                  <ScriptOutputOptions
                    source={c.node}
                    current={c.inputDocument}
                    kind={kind}
                    model={model}
                    shotIds={selected}
                    durations={c.durations}
                    onDurationsChange={c.setDurations}
                    imageVersionIds={c.imageVersionIds}
                    onImageVersionIdsChange={c.setImageVersionIds}
                    disabled={c.locked}
                  />
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
            <Tooltip content="相机参数目录及模型消费尚未接入">
              <span>
                <IconButton aria-label="相机参数尚未接入" disabled>
                  <Camera />
                </IconButton>
              </span>
            </Tooltip>
            <span className="ml-auto px-2 text-muted-foreground tabular-nums">
              已选{selected.length}/{c.visibleShots.length}
            </span>
            <Tooltip content="费用估算尚未接入">
              <span
                aria-label="费用估算未接入"
                className="inline-flex min-h-8 items-center gap-1 px-2 text-muted-foreground"
              >
                <Zap className="size-3.5" />—
              </span>
            </Tooltip>
            <IconButton
              aria-label={kind === 'image' ? '创建选中镜头的分镜组' : '创建选中镜头的视频组'}
              title={
                !selected.length
                  ? '请至少选择一个镜头'
                  : !model
                    ? '请先选择模型'
                    : '创建生成节点与分组，生成在组中运行'
              }
              disabled={c.locked || !selected.length || !model || !!checks.errors.length}
              variant="primary"
              className="size-9 rounded-[var(--radius-control)]"
              onClick={createOutput}
            >
              <ArrowUp />
            </IconButton>
          </div>
          {!!checks.errors.length && <Alert>{checks.errors[0]}</Alert>}
          {!!settings && !!model && settings.templateRevision !== model.revision && (
            <Button
              size="sm"
              variant="ghost"
              disabled={c.locked}
              onClick={() => changeModel(model.id)}
            >
              采用模型新版本
            </Button>
          )}
        </>
      )}
      <ConfirmationDialog
        open={confirmation !== null}
        options={{ title: '确认创建分镜组', cancelLabel: '返回', confirmLabel: '创建' }}
        confirmDisabled={
          c.locked || !riskAccepted || confirmation !== fingerprint || !!checks.errors.length
        }
        answer={(accepted) => {
          setConfirmation(null)
          if (
            accepted &&
            !c.locked &&
            riskAccepted &&
            confirmation === fingerprint &&
            !checks.errors.length
          )
            void c.output(kind, false, 'structured')
        }}
      >
        <div className="space-y-4">
          <ul className="max-h-64 space-y-1 overflow-auto text-sm text-muted-foreground">
            {checks.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
          <Checkbox label="知晓以上影响" checked={riskAccepted} onCheckedChange={setRiskAccepted} />
          {confirmation !== fingerprint && <Alert>输入已改变，请返回重新核对</Alert>}
        </div>
      </ConfirmationDialog>
      {(c.error || c.notice || modelError || (c.panel === 'script' && c.ai.catalog.isError)) && (
        <div
          role={c.error || modelError || c.ai.catalog.isError ? 'alert' : 'status'}
          className="flex items-center gap-2 text-muted-foreground"
        >
          {c.error ||
            modelError ||
            c.notice ||
            (c.panel === 'script' && c.ai.catalog.isError ? '文本模型读取失败' : '')}
          {c.ai.catalog.isError && c.panel === 'script' && (
            <Button size="sm" variant="ghost" onClick={() => void c.ai.catalog.refetch()}>
              重试读取
            </Button>
          )}
        </div>
      )}
    </section>
  )
}
