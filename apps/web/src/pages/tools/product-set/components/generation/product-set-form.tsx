import { marketingToolMessages as copy } from '@/i18n/messages/marketing-tools'
import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { GenerationCredits } from '@/components/credits/generation-credits'
import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { ProductToolFields } from './tool-fields'
import { productTools } from '@opengencanvas/client/lib/product-set/tools'
import { ProductOption as Option } from '@opengencanvas/ui/components/product-set/option'
import { Minus, Plus, ShoppingBag, Sparkles } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { ToolParameter } from '@opengencanvas/ui/components/platform/tool-parameter'
import { ImageToolReferences } from '@/components/media/references/image-reference-picker'
import {
  productPlatforms,
  productLanguages,
  productShotTypes,
} from '@opengencanvas/client/lib/product-set/options'
import type { useProductSet } from '../../hooks/use-product-set'
import { cn } from '@opengencanvas/ui/lib/utils'

type Workspace = ReturnType<typeof useProductSet>

export function ProductSetForm({
  state,
  userId,
  scopeId,
  onGenerate,
}: {
  state: Workspace
  userId: string
  scopeId: string
  onGenerate?: () => void
}) {
  const { selection, setSelection, submission, references, model, settings, recipe, replica } =
    state
  const locked = state.disabled || submission.busy
  const total = selection.white + selection.scene + selection.selling + selection.detail
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        if (state.canGenerate) onGenerate?.()
        state.generate()
      }}
      className="flex flex-col gap-5 p-5 text-sm"
    >
      <h1 className="flex items-center gap-2 font-medium">
        <ShoppingBag className="size-3.5" />
        {recipe?.title ?? productTools.find((item) => item.id === state.tool)?.name}
      </h1>
      {state.configurationIssue && <Alert>{state.configurationIssue}</Alert>}
      <ImageToolReferences
        userId={userId}
        scopeId={scopeId}
        references={references}
        limit={recipe && locked && !state.referenceLimit ? 1 : state.referenceLimit}
        disabled={locked}
        styleControl={null}
        label={recipe ? copy.product : '商品原图'}
        product={!!recipe}
        inlineUpload={!!recipe}
        exclude={state.styleReference.assets.map((asset) => asset.id)}
      />
      {state.tool === 'hot-seller-replicate' && (
        <ImageToolReferences
          userId={userId}
          scopeId={scopeId}
          references={state.styleReference}
          limit={1}
          disabled={locked}
          styleControl={null}
          label={recipe?.reference ?? '参考图（爆款图）'}
          product={!!recipe}
          inlineUpload={!!recipe}
          exclude={references.assets.map((asset) => asset.id)}
        />
      )}
      {replica !== 'product-swap' &&
        state.tool !== 'product-retouch' &&
        state.tool !== 'product-recolor' && (
          <div className="grid grid-cols-2 gap-3">
            <Option
              label="上架平台"
              value={selection.platform}
              options={productPlatforms}
              disabled={locked}
              onChange={(platform) => setSelection({ ...selection, platform })}
            />
            <Option
              label="语言"
              value={selection.language}
              options={productLanguages}
              disabled={locked}
              onChange={(language) => setSelection({ ...selection, language })}
            />
          </div>
        )}
      {model?.fields
        .filter((field) => field.kind === 'choices' && field.visual === 'ratio')
        .map((field) => (
          <section key={field.key} className="space-y-2">
            <span className="block text-soft">图片比例</span>
            <ToolParameter
              field={field}
              value={settings?.parameters[field.key]}
              disabled={locked}
              onChange={(value) =>
                state.setSettings((previous) =>
                  previous
                    ? { ...previous, parameters: { ...previous.parameters, [field.key]: value } }
                    : previous,
                )
              }
            />
          </section>
        ))}
      <section className="space-y-2">
        <label htmlFor="product-set-requirements" className="block text-soft">
          {recipe?.field ??
            (state.tool === 'product-set' || state.tool === 'detail-page'
              ? '商品卖点与要求'
              : '补充要求')}
        </label>
        <textarea
          id="product-set-requirements"
          value={state.prompt}
          maxLength={3000 - (recipe ? recipe.direction.length + 1 : 0)}
          placeholder={recipe?.placeholder}
          rows={4}
          disabled={locked}
          onChange={(event) => state.setPrompt(event.target.value)}
          className="block min-h-28 w-full resize-y rounded-xl border border-border bg-surface-dim p-3 leading-6 outline-none focus:border-border-strong focus-visible:outline-none"
        />
      </section>
      {!recipe && (
        <ProductToolFields selection={selection} onChange={setSelection} disabled={locked} />
      )}
      {state.tool === 'product-set' && (
        <section className="space-y-3" aria-label="套图结构">
          <span className="block text-soft">套图结构</span>
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="结构模式">
            {(['smart', 'custom'] as const).map((mode) => (
              <Tooltip
                key={mode}
                content={
                  mode === 'smart'
                    ? '白底图 1 张、场景图 2 张、卖点图 2 张、细节图 2 张；不读取或分析商品图'
                    : '白底图至少 1 张，整组最多 12 张'
                }
              >
                <Button
                  type="button"
                  variant="ghost"
                  disabled={locked}
                  aria-pressed={selection.mode === mode}
                  className={cn(
                    'h-10 w-full border border-border px-2',
                    selection.mode === mode && 'border-contrast/50 bg-contrast/5 text-foreground',
                  )}
                  onClick={() => setSelection({ ...selection, mode })}
                >
                  {mode === 'smart' ? '推荐结构' : '自定义'}
                </Button>
              </Tooltip>
            ))}
          </div>
          <div className="divide-y divide-contrast/5">
            {productShotTypes.map(([key, label]) => {
              const value = selection.mode === 'smart' ? (key === 'white' ? 1 : 2) : selection[key]
              return (
                <div key={key} className="flex h-12 items-center justify-between gap-3">
                  <span>{label}</span>
                  <div className="flex items-center gap-2">
                    {selection.mode === 'custom' && (
                      <IconButton
                        aria-label={`减少${label}`}
                        disabled={locked || value <= (key === 'white' ? 1 : 0)}
                        onClick={() => setSelection({ ...selection, [key]: value - 1 })}
                      >
                        <Minus />
                      </IconButton>
                    )}
                    <span aria-label={`${label}数量`} className="w-6 text-center tabular-nums">
                      {value}
                    </span>
                    {selection.mode === 'custom' && (
                      <IconButton
                        aria-label={`增加${label}`}
                        disabled={locked || value >= 6 || total >= 12}
                        onClick={() => setSelection({ ...selection, [key]: value + 1 })}
                      >
                        <Plus />
                      </IconButton>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      )}
      {recipe && state.issue === recipe.duplicate && <Alert>{state.issue}</Alert>}
      {(state.configurationIssue || state.error) && !state.retryEstimate && (
        <Button
          type="button"
          variant="ghost"
          disabled={submission.busy}
          onClick={() => void state.reload()}
        >
          重新载入配置
        </Button>
      )}
      <FormError>{state.error}</FormError>
      {submission.pending && (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="secondary"
            disabled={submission.busy}
            onClick={() => {
              if (submission.pending) void submission.reconcile(submission.pending)
            }}
          >
            核对任务
          </Button>
          {submission.retryable && (
            <Button
              type="button"
              variant="secondary"
              disabled={locked}
              onClick={() => {
                if (submission.pending) void submission.submit(submission.pending)
              }}
            >
              重试原请求
            </Button>
          )}
        </div>
      )}
      <div className="flex items-center gap-2">
        <GenerationCredits
          amount={state.estimatedCredits}
          description={state.estimateDescription}
          deferred={state.deferredCost}
          onRetry={state.retryEstimate}
        />
        <Tooltip content={state.issue || '生成后逐张归档，可在作品中核对任务和下载'}>
          <Button
            type="submit"
            variant="generate"
            disabled={!state.canGenerate}
            className="min-w-0 flex-1 px-4"
          >
            <span className="flex items-center gap-2">
              {submission.busy ? <Spinner aria-hidden /> : <Sparkles className="size-3.5" />}
              {submission.busy
                ? '提交中'
                : state.tool === 'product-set'
                  ? `生成套图 · ${selection.mode === 'smart' ? 7 : total} 张`
                  : state.tool === 'detail-page'
                    ? `生成详情页 · ${selection.modules?.length ?? 0} 张`
                    : state.tool === 'hot-seller-replicate'
                      ? (recipe?.generate ?? '生成复刻图')
                      : state.tool === 'product-retouch'
                        ? '生成精修图'
                        : '生成换色图'}
            </span>
          </Button>
        </Tooltip>
      </div>
    </form>
  )
}
