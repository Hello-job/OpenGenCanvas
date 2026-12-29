import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { GenerationCredits } from '@/components/credits/generation-credits'
import { CreationLibrary } from '@/components/media/image-creations/creation-library'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { useEffect, useRef, useState } from 'react'
import { CatalogBackLink } from '@/pages/tools/catalog'
import { History, X } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { ToolParameter } from '@opengencanvas/ui/components/platform/tool-parameter'
import { ToolModelPicker } from '@opengencanvas/ui/components/platform/tool-model-picker'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { cn } from '@opengencanvas/ui/lib/utils'
import { useImageCreationEditor } from '@/lib/image-creations'
import { ImageToolReferences } from '@/components/media/references/image-reference-picker'
import { SidebarImageParameters } from '@/components/media/generation/image-parameters'
import { CreationVersionDetail } from '@/components/media/image-creations/creation-version-detail'
import { uploadImageToolReference } from '@/lib/image-tool/services/image-tool'
import { PresetGallery } from './preset-gallery'
import { AdaptationOptions } from './adaptation-options'
import {
  type dedicatedImageTools,
  resolveTargets,
  targetLabel,
} from '@/lib/image-tool/dedicated-tools'
import {
  presetImage,
  makeoverPresets,
  remakePresets,
  type RemakePreset,
} from '@opengencanvas/client/lib/image-presets'
import { useToolMedia } from '@/lib/media/hooks/use-tool-media'

export function ImageRemakeWorkspace({
  tool,
  userId,
  scopeId,
  writable,
  onBusy,
}: {
  tool: (typeof dedicatedImageTools)[number]
  userId: string
  scopeId: string
  writable: boolean
  onBusy: (busy: boolean) => void
}) {
  const media = useToolMedia()
  const presetSource = (preset: RemakePreset) =>
    media(`example.${tool.id}.${preset.id}`, presetImage(preset))
  const makeover = tool.id === 'image-makeover'
  const hasPresets = makeover || tool.id === 'image-remake'
  const translation = tool.id === 'image-translate'
  const newLabel = tool.id === 'image-remake' ? '新建复刻' : '新建' + tool.name
  const [library, setLibrary] = useState(false)
  const [importing, setImporting] = useState(false)
  const importLock = useRef(false)
  const importRequests = useRef(new Map<string, string>())
  const [error, setError] = useState('')
  const e = useImageCreationEditor(userId, scopeId, writable, tool.id, `tool:${tool.id}`, importing)
  const [pane, setPane] = useState<'auto' | 'presets' | 'edit'>('auto')
  const gallery = useRef<HTMLDivElement>(null)
  const disabled = e.locked || e.busy || !!e.submission.pending
  const result = !!e.creationId && pane !== 'presets'
  const selected = e.input.creation?.remakeReference?.preset
  const quoteReady =
    e.references.assets.length > 0 &&
    (hasPresets ? e.styleReference.assets.length > 0 : !!e.raw.creation?.targets?.length)
  const resolution = e.model?.fields.find((field) => field.key === 'resolution')
  useEffect(() => {
    onBusy(e.busy)
    return () => onBusy(false)
  }, [e.busy, onBusy])
  useEffect(() => {
    if (e.submission.result?.versionId) setPane('auto')
  }, [e.submission.result?.versionId])

  function showPresets() {
    setPane('presets')
    requestAnimationFrame(() => {
      const panel = gallery.current
      const option =
        panel?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]') ??
        panel?.querySelector<HTMLButtonElement>('button[aria-pressed]')
      const target = option ?? panel
      target?.focus()
      option?.scrollIntoView({ block: 'nearest' })
    })
  }
  async function choose(preset: RemakePreset) {
    if (disabled || importLock.current) return
    if (selected === preset.id) {
      setPane('edit')
      return
    }
    importLock.current = true
    setImporting(true)
    setError('')
    try {
      const src = presetSource(preset)
      const response = await fetch(src)
      if (!response.ok) throw new Error('预设图片读取失败，请重新选择')
      const blob = await response.blob()
      const file = new File([blob], preset.id, { type: blob.type })
      const requestId = importRequests.current.get(src) ?? crypto.randomUUID()
      importRequests.current.set(src, requestId)
      const asset = await uploadImageToolReference({ scopeId, requestId }, file)
      if (e.references.assets.some((subject) => subject.id === asset.id))
        throw new Error('这张图片已用作主体，请选择其他参考图')
      e.styleReference.replace([asset])
      e.patch({
        creation: { ...e.raw.creation!, remakeReference: { assetId: asset.id, preset: preset.id } },
      })
      setPane(e.creationId && window.matchMedia('(min-width: 768px)').matches ? 'presets' : 'edit')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '载入预设失败')
    } finally {
      importLock.current = false
      setImporting(false)
    }
  }
  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 bg-background p-3 text-sm sm:gap-5 sm:p-5">
      <header className="flex min-h-9 items-center gap-3">
        <CatalogBackLink scopeId={scopeId} fallback="图片" />
        <h1 className="mr-auto font-semibold">{tool.name}</h1>
        <IconButton
          aria-label="打开创作记录"
          disabled={e.busy || !!e.submission.pending}
          onClick={() => setLibrary(true)}
        >
          <History />
        </IconButton>
        {(e.creationId || e.input.inputAssetIds.length > 0 || e.raw.prompt) && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={disabled}
            onClick={async () => {
              e.newCreation(tool.id)
              setError('')
              setPane('edit')
            }}
          >
            {newLabel}
          </Button>
        )}
        {pane === 'presets' && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="md:hidden"
            onClick={() => setPane('edit')}
          >
            返回编辑
          </Button>
        )}
        {e.creationId && pane !== 'auto' && (
          <Button type="button" size="sm" variant="ghost" onClick={() => setPane('auto')}>
            查看作品
          </Button>
        )}
      </header>
      <div className="grid min-h-0 flex-1 gap-4 md:grid-cols-[minmax(18rem,30%)_minmax(0,1fr)] md:gap-5 xl:grid-cols-[25rem_minmax(0,1fr)]">
        <form
          onSubmit={(event) => {
            event.preventDefault()
            if (!disabled) e.generate()
          }}
          className={cn(
            'flex min-h-0 flex-col rounded-[20px] bg-card md:flex',
            (pane === 'presets' || (result && pane === 'auto')) && 'hidden',
          )}
        >
          <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-3">
            {hasPresets && (
              <ImageToolReferences
                userId={userId}
                scopeId={scopeId}
                references={e.styleReference}
                limit={1}
                disabled={disabled}
                product
                styleControl={null}
                label={makeover ? '妆造参考图' : '参考图'}
                uploadLabel={makeover ? '添加妆造参考图' : '添加参考图'}
                exclude={e.references.assets.map((asset) => asset.id)}
                onPresets={showPresets}
              />
            )}
            <ImageToolReferences
              userId={userId}
              scopeId={scopeId}
              references={e.references}
              inlineUpload={!hasPresets}
              limit={e.limit}
              disabled={disabled}
              product
              styleControl={null}
              label={hasPresets ? (makeover ? '人物图' : '主体图片') : '原图'}
              uploadLabel={hasPresets ? (makeover ? '添加人物图' : '添加主体图片') : '添加原图'}
              exclude={e.styleReference.assets.map((asset) => asset.id)}
            />
            {!hasPresets && (
              <AdaptationOptions
                translation={translation}
                targets={e.raw.creation?.targets ?? []}
                disabled={disabled}
                onChange={(targets) =>
                  e.patch({
                    count: Math.max(1, targets.length),
                    creation: {
                      ...e.raw.creation!,
                      targets: resolveTargets(targets, e.model),
                      slots: undefined,
                    },
                  })
                }
              />
            )}
            {tool.id !== 'image-resize' && (
              <label className="flex flex-col gap-2">
                补充要求
                <textarea
                  disabled={disabled}
                  maxLength={3000}
                  rows={3}
                  placeholder="补充图片细节或创作要求（选填）"
                  value={e.raw.prompt}
                  onChange={(event) => e.patch({ prompt: event.target.value })}
                  className="min-h-20 resize-y rounded-2xl border border-transparent bg-tool-fill p-3 text-foreground outline-none focus:border-border-strong"
                />
              </label>
            )}
          </div>
          <footer className="space-y-2 p-3">
            <FormError>
              {error ||
                e.error ||
                (e.initialized && !e.model
                  ? hasPresets
                    ? '当前空间没有可用的双图生成模型'
                    : '当前空间没有可用的图片编辑模型'
                  : e.initialized && (!e.template || quoteReady)
                    ? e.issue
                    : '')}
            </FormError>
            {e.draft.error ? (
              <Button type="button" variant="ghost" onClick={e.draft.reload}>
                重新读取草稿
              </Button>
            ) : (
              e.retryRead && (
                <Button type="button" variant="ghost" onClick={() => void e.retryRead?.()}>
                  重新读取
                </Button>
              )
            )}
            {e.submission.pending && (
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={e.busy}
                  onClick={() =>
                    e.submission.pending && void e.submission.reconcile(e.submission.pending)
                  }
                >
                  核对任务
                </Button>
                {e.submission.retryable && (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={e.busy || e.locked}
                    onClick={() =>
                      e.submission.pending && void e.submission.submit(e.submission.pending)
                    }
                  >
                    重试原请求
                  </Button>
                )}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              {hasPresets && e.model ? (
                <SidebarImageParameters
                  model={e.model}
                  settings={e.settings}
                  disabled={disabled}
                  onChange={(key, value) =>
                    e.patch({ parameters: { ...e.raw.parameters, [key]: value } })
                  }
                />
              ) : (
                resolution && (
                  <ToolParameter
                    field={resolution}
                    value={e.raw.parameters[resolution.key]}
                    disabled={disabled}
                    onChange={(value) =>
                      e.patch({ parameters: { ...e.raw.parameters, [resolution.key]: value } })
                    }
                  />
                )
              )}
              {(e.models.length > 1 || !e.model) && (
                <ToolModelPicker
                  models={e.models}
                  model={e.model}
                  disabled={disabled}
                  onSelect={e.setModel}
                />
              )}
              <span aria-live="polite" className="ml-auto text-soft">
                {e.draft.status}
              </span>
            </div>
            {!hasPresets && (
              <span className="block text-soft">{e.raw.creation?.targets?.length ?? 0} 张图片</span>
            )}
            <div className="flex items-center gap-2">
              <GenerationCredits amount={e.estimatedCredits} description={e.cost} />
              <Button
                type="submit"
                variant="generate"
                disabled={!e.canGenerate || disabled}
                className="min-w-0 flex-1"
              >
                {(e.submission.busy || importing) && <Spinner aria-hidden />}
                生成
              </Button>
            </div>
            {e.styleReference.assets.length > 0 && (
              <Button
                type="button"
                variant="ghost"
                className="w-full md:hidden"
                onClick={showPresets}
              >
                选择效果预设
              </Button>
            )}
          </footer>
        </form>
        <div
          ref={gallery}
          tabIndex={-1}
          className={cn(
            'min-h-0 min-w-0 flex-col outline-none md:flex',
            pane === 'presets' || (result && pane === 'auto') ? 'flex' : 'hidden',
          )}
        >
          {result ? (
            <CreationVersionDetail
              key={e.creationId}
              editor={e}
              userId={userId}
              scopeId={scopeId}
              backLabel={hasPresets ? '选择效果预设' : '返回编辑'}
              onBack={() =>
                hasPresets
                  ? showPresets()
                  : setPane(window.matchMedia('(min-width: 768px)').matches ? 'presets' : 'edit')
              }
              onEdit={() => setPane('edit')}
            />
          ) : hasPresets ? (
            <PresetGallery
              title={tool.name}
              uniform={makeover}
              presets={makeover ? makeoverPresets : remakePresets}
              selected={selected}
              disabled={disabled}
              source={presetSource}
              choose={(preset) => void choose(preset)}
            />
          ) : (
            <section
              aria-label="原图预览"
              className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 rounded-[20px] border border-line p-5"
            >
              <img
                alt={e.references.assets.length ? '原图预览' : ''}
                src={e.references.assets[0]?.url ?? media(`example.${tool.id}.preview`, tool.cover)}
                className="max-h-[65%] max-w-[85%] rounded-xl object-contain"
              />
              {!e.references.assets.length && <h2 className="font-medium">{tool.name}</h2>}
              {!!e.raw.creation?.targets?.length && (
                <span className="text-soft">
                  {e.raw.creation.targets.map(targetLabel).join(' · ')}
                </span>
              )}
            </section>
          )}
        </div>
      </div>
      <Dialog.Root open={library} onOpenChange={setLibrary}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
          <Dialog.Content
            aria-describedby={undefined}
            className="fixed inset-4 z-50 mx-auto flex max-w-4xl flex-col overflow-y-auto rounded-[var(--radius-dialog)] bg-popover p-4 text-sm"
          >
            <header className="flex items-center justify-between pb-3">
              <Dialog.Title>{tool.name}记录</Dialog.Title>
              <Dialog.Close asChild>
                <IconButton aria-label="关闭记录">
                  <X />
                </IconButton>
              </Dialog.Close>
            </header>
            <CreationLibrary
              userId={userId}
              scopeId={scopeId}
              dedicatedTool={tool.id}
              onOpen={async (creation) => {
                const version = creation.versions.find((v) => v.templateId === tool.id)
                if (!version) return
                e.loadVersion(creation, version)
                setLibrary(false)
                setPane('auto')
              }}
            />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </main>
  )
}
