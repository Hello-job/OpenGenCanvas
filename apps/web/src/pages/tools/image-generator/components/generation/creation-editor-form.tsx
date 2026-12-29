import {
  ProductOutputSettings,
  PosterReference,
  ShotTypePicker,
  ProductToolFields,
} from '@/pages/tools/product-set'
import { imageSizeOptions } from '@opengencanvas/client/lib/models/parameters'
import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { ImageSizeControls } from '@/components/media/image-size-controls'
import { GenerationCredits } from '@/components/credits/generation-credits'
import { useId } from 'react'
import { ChevronDown, CircleHelp, FileText, Minus, Plus, RefreshCw } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { ProductOption } from '@opengencanvas/ui/components/product-set/option'
import { ImageToolReferences } from '@/components/media/references/image-reference-picker'
import { ImageStylePicker } from './style-picker'
import { ToolModelPicker } from '@opengencanvas/ui/components/platform/tool-model-picker'
import { ToolParameter } from '@opengencanvas/ui/components/platform/tool-parameter'
import {
  productPlatforms,
  productLanguages,
  defaultProductSet,
  selectShotTypes,
  productShotTypes,
} from '@opengencanvas/client/lib/product-set/options'
import type { ImageCreationEditor } from '@/lib/image-creations'
import type { ProductSetSelection } from '@opengencanvas/client/types/image-tool'
import { cn } from '@opengencanvas/ui/lib/utils'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { ToolTabs } from '@/components/platform/tool-tabs'
import { ModelIcon } from '@opengencanvas/ui/components/icons/model-icon'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'

export function CreationEditorForm({
  editor: e,
  userId,
  scopeId,
  onTemplates,
  onHelp,
  replica = false,
  productWorkspace = false,
}: {
  editor: ImageCreationEditor
  userId: string
  scopeId: string
  onTemplates?: () => void
  replica?: boolean
  productWorkspace?: boolean
  onHelp?: () => void
}) {
  const promptId = useId()
  const templateLabelId = useId()
  const selection = e.raw.productSet
  const disabled = e.locked || e.submission.busy
  const hasTemplate = !!e.template && e.template.id !== 'free'
  const updateSelection = (productSet: ProductSetSelection) =>
    e.patch({ productSet, creation: { ...e.raw.creation!, slots: undefined } })
  const count =
    e.raw.creation?.slots?.length ||
    (selection?.mode === 'types'
      ? (selection.shotTypes?.length ?? 0)
      : e.shots.length || e.raw.count)
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        e.generate()
      }}
      className="flex min-h-full flex-col gap-6 p-4 text-sm"
    >
      {productWorkspace && (
        <div className="flex items-center justify-end gap-1">
          <Tooltip content={e.template?.name ?? '模板'}>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={e.busy || !!e.submission.pending}
              onClick={onTemplates}
            >
              <FileText className="size-3.5" />
              模板
            </Button>
          </Tooltip>
          <Tooltip content="帮助">
            <IconButton type="button" aria-label="图片生成器帮助" onClick={onHelp}>
              <CircleHelp />
            </IconButton>
          </Tooltip>
        </div>
      )}
      {!replica && !productWorkspace && (
        <div className="hidden md:block">
          <ToolTabs active="image" />
        </div>
      )}
      {!replica &&
        !productWorkspace &&
        (hasTemplate ? (
          <section aria-labelledby={templateLabelId} className="space-y-2">
            <h1 id={templateLabelId} className="text-soft">
              当前模板
            </h1>
            <Button
              type="button"
              variant="outline"
              pressScale={1}
              aria-label={`更换模板：${e.template?.name}`}
              disabled={e.busy || !!e.submission.pending}
              onClick={onTemplates}
              className="h-auto min-h-14 w-full justify-start gap-2 rounded-xl p-2 text-left"
            >
              {e.template?.previewUrl ? (
                <img
                  src={e.template.previewUrl}
                  alt=""
                  className="h-10 w-13 shrink-0 rounded-lg object-cover object-top"
                />
              ) : (
                <FileText aria-hidden className="size-3.5 shrink-0 text-soft" />
              )}
              <span className="min-w-0 flex-1 truncate font-medium">{e.template?.name}</span>
              <ChevronDown aria-hidden className="size-3.5 shrink-0 text-soft" />
            </Button>
          </section>
        ) : (
          <div className="flex min-h-18 shrink-0 items-center justify-between gap-2 rounded-xl bg-surface-dim p-2 pl-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1">
                <h1 className="truncate font-semibold">
                  {selection ? (e.template?.name ?? '图片生成器') : '图片生成器'}
                </h1>
                <Tooltip content="帮助">
                  <IconButton aria-label="图片生成器帮助" onClick={onHelp}>
                    <CircleHelp />
                  </IconButton>
                </Tooltip>
              </div>
              <span aria-live="polite" className="block truncate text-soft">
                {e.draft.status}
              </span>
            </div>
            <Tooltip content={e.template?.name ?? '选择模板'}>
              <Button
                type="button"
                variant="ghost"
                disabled={e.busy || !!e.submission.pending}
                onClick={onTemplates}
                className="size-14 shrink-0 flex-col gap-1 rounded-lg bg-contrast/5 p-2"
              >
                <FileText className="size-3.5" />
                模板
              </Button>
            </Tooltip>
          </div>
        ))}
      {!selection && (
        <section aria-label="模型" className="space-y-2">
          <span className="block text-soft">模型</span>
          <ToolModelPicker
            models={e.models}
            model={e.model}
            disabled={disabled}
            onSelect={e.setModel}
          />
        </section>
      )}
      <ImageToolReferences
        userId={userId}
        scopeId={scopeId}
        product={!!selection}
        primaryReference={e.tool === 'product-set' && selection?.mode === 'types'}
        label={selection ? '商品图' : '参考图'}
        references={e.references}
        limit={e.limit}
        disabled={disabled}
        styleControl={
          selection ? null : (
            <ImageStylePicker
              userId={userId}
              scopeId={scopeId}
              references={e.references}
              limit={e.limit}
              value={e.style}
              disabled={disabled}
              onChange={(style) =>
                e.patch({ style: style ? { id: style.id, revision: style.revision } : undefined })
              }
            />
          )
        }
      />
      {selection && (e.tool === 'product-set' || e.tool === 'detail-page') && (
        <details key={e.tool} open className="rounded-lg border border-line bg-field px-3">
          <summary className="flex min-h-10 cursor-pointer items-center gap-2">
            <span className="flex-1">{e.tool === 'product-set' ? '图片类型' : '图片结构'}</span>
            <span className="text-soft">{count} 张</span>
            <ChevronDown className="size-3.5" />
          </summary>
          <div className="space-y-3 pb-3">
            {e.tool === 'product-set' ? (
              <CreationStructure
                selection={selection}
                onChange={updateSelection}
                disabled={disabled}
              />
            ) : (
              <ProductToolFields
                selection={selection}
                onChange={updateSelection}
                disabled={disabled}
              />
            )}
          </div>
        </details>
      )}
      {e.tool === 'hot-seller-replicate' && (
        <PosterReference
          userId={userId}
          scopeId={scopeId}
          references={e.styleReference}
          disabled={disabled}
        />
      )}
      {selection && e.tool !== 'product-retouch' && e.tool !== 'product-recolor' && (
        <div className="grid grid-cols-2 gap-4">
          <ProductOption
            label="电商平台"
            value={selection.platform}
            options={productPlatforms}
            disabled={disabled}
            onChange={(platform) => updateSelection({ ...selection, platform })}
          />
          <ProductOption
            label="语种"
            value={selection.language}
            options={productLanguages}
            disabled={disabled}
            onChange={(language) => updateSelection({ ...selection, language })}
          />
        </div>
      )}
      <div className="space-y-2">
        <label htmlFor={promptId} className="block text-soft">
          {selection ? '补充要求' : '提示词'}
        </label>
        <textarea
          id={promptId}
          value={e.raw.prompt}
          maxLength={selection ? 3000 : 10000}
          disabled={disabled}
          rows={5}
          onChange={(event) => e.patch({ prompt: event.target.value })}
          className="block min-h-40 w-full resize-y rounded-xl border border-line bg-field p-3 leading-6 outline-none focus:border-border-strong focus-visible:outline-none"
        />
      </div>
      {!!e.template?.variables?.length && (
        <div className="space-y-6">
          {e.template.variables.map((field) => {
            const value = e.raw.creation?.values?.[field.key] ?? field.defaultValue
            const onChange = (next: string) =>
              e.patch({
                creation: {
                  ...e.raw.creation!,
                  values: { ...e.raw.creation?.values, [field.key]: next },
                },
              })
            return field.options.length ? (
              <ProductOption
                key={field.key}
                label={field.label}
                value={value}
                options={field.options.map((option) => [option, option])}
                disabled={disabled}
                onChange={onChange}
              />
            ) : (
              <label key={field.key} className="grid gap-2 text-soft">
                {field.label}
                <Input
                  value={value}
                  required={field.required}
                  maxLength={2000}
                  disabled={disabled}
                  onChange={(event) => onChange(event.target.value)}
                />
              </label>
            )
          })}
        </div>
      )}
      {e.creationId && (
        <div className="space-y-2">
          <span className="block text-soft">修改范围</span>
          <div
            role="group"
            aria-label="修改范围"
            className="grid grid-cols-2 rounded-lg border border-line"
          >
            {[false, true].map((single) => (
              <Button
                key={String(single)}
                type="button"
                variant="ghost"
                disabled={disabled || (single && !e.selected)}
                aria-pressed={single === !!e.raw.creation?.slots?.length}
                className={cn(
                  'h-9 rounded-lg',
                  single === !!e.raw.creation?.slots?.length &&
                    'border border-contrast/50 bg-contrast/5',
                )}
                onClick={() => e.selectScope(single)}
              >
                {single ? '选中图片' : '整组'}
              </Button>
            ))}
          </div>
        </div>
      )}
      {selection &&
        (e.tool === 'product-retouch' ||
          e.tool === 'product-recolor' ||
          e.tool === 'hot-seller-replicate') && (
          <ProductToolFields selection={selection} onChange={updateSelection} disabled={disabled} />
        )}
      <div className="flex flex-wrap items-start gap-2">
        {!selection && (
          <div role="group" aria-label="张数" className="flex h-9 items-center rounded-lg bg-field">
            <IconButton
              aria-label="减少张数"
              disabled={disabled || e.raw.count <= 1}
              onClick={() =>
                e.patch({
                  count: e.raw.count - 1,
                  creation: { ...e.raw.creation!, slots: undefined },
                })
              }
            >
              <Minus />
            </IconButton>
            <span className="min-w-4 text-center tabular-nums">{e.raw.count}</span>
            <IconButton
              aria-label="增加张数"
              disabled={disabled || e.raw.count >= 4}
              onClick={() =>
                e.patch({
                  count: e.raw.count + 1,
                  creation: { ...e.raw.creation!, slots: undefined },
                })
              }
            >
              <Plus />
            </IconButton>
          </div>
        )}
        {selection && e.model && (
          <span className="flex h-9 items-center gap-2 text-soft">
            <ModelIcon model={e.model} />
            {e.model.name}
          </span>
        )}
        {e.model?.fields
          .filter(
            (field) =>
              e.tool !== 'product-set' ||
              ((field.kind !== 'choices' || field.visual !== 'ratio') &&
                field.key !== 'resolution'),
          )
          .map((field) => {
            const blocked =
              disabled || (!!selection && (field.kind !== 'choices' || field.visual !== 'ratio'))
            const sizeOptions = imageSizeOptions(field)
            const onChange = (value: string | number | boolean) =>
              e.patch({ parameters: { ...e.raw.parameters, [field.key]: value } })
            if (sizeOptions)
              return (
                <ImageSizeControls
                  key={field.key}
                  options={sizeOptions}
                  value={e.settings.parameters[field.key]}
                  defaultValue={field.default}
                  disabled={blocked}
                  onChange={onChange}
                />
              )
            return (
              <ToolParameter
                key={field.key}
                field={field}
                value={e.settings.parameters[field.key]}
                disabled={blocked}
                onChange={onChange}
              />
            )
          })}
      </div>
      <FormError>
        {e.error ||
          (e.initialized &&
          (e.raw.prompt ||
            e.references.assets.length ||
            !e.template ||
            e.template.revision !== e.raw.creation?.templateRevision ||
            (e.tool && e.config.isSuccess && !e.configuration?.available))
            ? e.issue
            : '')}
      </FormError>
      {(e.draft.error || e.retryRead || e.configIssue) && (
        <Button
          type="button"
          variant="ghost"
          disabled={e.busy}
          onClick={async () => {
            if (e.draft.error) e.draft.reload()
            else if (e.retryRead) void e.retryRead()
            else void e.reloadConfig()
          }}
        >
          重新读取
        </Button>
      )}
      {e.submission.pending && (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="secondary"
            disabled={e.busy}
            onClick={() => {
              if (e.submission.pending) void e.submission.reconcile(e.submission.pending)
            }}
          >
            <RefreshCw className="size-3.5" />
            核对任务
          </Button>
          {e.submission.retryable && (
            <Button
              type="button"
              variant="secondary"
              disabled={disabled}
              onClick={() => {
                if (e.submission.pending) void e.submission.submit(e.submission.pending)
              }}
            >
              重试原请求
            </Button>
          )}
        </div>
      )}
      <div className="sticky bottom-0 z-20 -mx-4 mt-auto bg-sidebar p-4">
        {hasTemplate && (
          <span aria-live="polite" className="mb-2 block truncate text-soft">
            {e.draft.status}
          </span>
        )}
        <div className="flex items-center gap-2">
          {e.tool === 'product-set' && (
            <>
              <ProductOutputSettings editor={e} disabled={disabled} />
              <output aria-label="生成张数" className="shrink-0 text-soft tabular-nums">
                {count} 张
              </output>
            </>
          )}
          <GenerationCredits amount={e.estimatedCredits} description={e.cost} />
          <Button
            type="submit"
            variant="generate"
            disabled={!e.canGenerate}
            className="min-w-0 flex-1 flex-wrap gap-x-1.5"
          >
            {e.submission.busy && <Spinner aria-hidden />}
            {e.creationId ? '生成新版本' : '生成'}
            {selection && e.tool !== 'product-set' && <span aria-live="polite">{count} 张</span>}
          </Button>
        </div>
      </div>
    </form>
  )
}

function CreationStructure({
  selection: c,
  onChange,
  disabled,
}: {
  selection: ProductSetSelection
  onChange: (value: ProductSetSelection) => void
  disabled: boolean
}) {
  const total = c.white + c.scene + c.selling + c.detail
  return (
    <>
      <div role="group" aria-label="结构模式" className="flex flex-wrap gap-1">
        {(['types', 'smart', 'custom'] as const).map((mode) => (
          <Button
            key={mode}
            type="button"
            variant="ghost"
            disabled={disabled}
            aria-pressed={c.mode === mode}
            className={cn(
              'h-9 border border-line',
              c.mode === mode && 'border-contrast/50 bg-contrast/5',
            )}
            onClick={() => {
              if (mode === c.mode) return
              onChange(
                mode === 'types'
                  ? selectShotTypes(c)
                  : {
                      ...c,
                      ...(c.mode === 'types'
                        ? { white: defaultProductSet.white, scene: 2, selling: 2, detail: 2 }
                        : {}),
                      shotTypes: undefined,
                      mode,
                    },
              )
            }}
          >
            {mode === 'types' ? '选图型' : mode === 'smart' ? '推荐结构' : '自定义'}
          </Button>
        ))}
      </div>
      {c.mode === 'types' ? (
        <ShotTypePicker selection={c} onChange={onChange} disabled={disabled} />
      ) : (
        productShotTypes.map(([key, label]) => (
          <div key={key} className="flex min-h-9 items-center justify-between">
            <span>{label}</span>
            <div className="flex items-center gap-2">
              <IconButton
                aria-label={`减少${label}`}
                disabled={disabled || c.mode === 'smart' || c[key] <= (key === 'white' ? 1 : 0)}
                onClick={() => onChange({ ...c, [key]: c[key] - 1 })}
              >
                <Minus />
              </IconButton>
              <span>{c.mode === 'smart' ? (key === 'white' ? 1 : 2) : c[key]}</span>
              <IconButton
                aria-label={`增加${label}`}
                disabled={disabled || c.mode === 'smart' || c[key] >= 6 || total >= 12}
                onClick={() => onChange({ ...c, [key]: c[key] + 1 })}
              >
                <Plus />
              </IconButton>
            </div>
          </div>
        ))
      )}
    </>
  )
}
