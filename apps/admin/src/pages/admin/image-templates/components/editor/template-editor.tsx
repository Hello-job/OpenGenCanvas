import { imageTemplateMessages as messages } from '@/i18n/messages/image-templates'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { useState } from 'react'
import { RefreshCw, Upload, History } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Input, Textarea } from '@/components/ui/beui/input'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { ProductOption } from '@opengencanvas/ui/components/product-set/option'
import { AdminError } from '@/pages/admin/components/request-error'
import { AdminField, AdminNumber, AdminDisclosure } from '@/pages/admin/components/form-fields'
import {
  EditorBody,
  EditorDialog,
  EditorFooter,
  EditorCancel,
} from '@/pages/admin/components/editor-dialog'
import { useImageTemplateDetail } from '../../hooks/use-image-template-admin'
import {
  getImageTemplateAdmin,
  saveImageTemplate,
  publishImageTemplate,
  templateCoverSrc,
  uploadTemplateCover,
} from '../../services/image-template-admin'
import { APIError } from '@opengencanvas/client/services/api/auth'
import { templateCategories } from '@opengencanvas/client/lib/image-creations/templates'
import { productTools } from '@opengencanvas/client/lib/product-set/tools'
import { TemplateVariablesEditor } from './template-variables-editor'
import type {
  ImageTemplate,
  ImageTemplateConfig,
  ImageTemplateDraft,
  ImageTemplateDetail,
} from '@opengencanvas/client/types/image-creations'

const normalize = (value?: ImageTemplate): ImageTemplateDraft => ({
  id: value?.id ?? '',
  revision: '',
  name: value?.name ?? '',
  category: value?.category ?? 'photography',
  prompt: value?.prompt ?? '',
  productTool: value?.productTool,
  previewUrl: value?.previewUrl ?? '',
  defaultPrompt: value?.defaultPrompt ?? '',
  defaultCount: value?.defaultCount ?? 1,
  minReferences:
    value?.minReferences ??
    (value?.productTool === 'hot-seller-replicate' ? 2 : value?.productTool ? 1 : 0),
  maxReferences:
    value?.maxReferences ??
    (value?.productTool === 'product-retouch' || value?.productTool === 'product-recolor' ? 1 : 4),
  variables: value?.variables ?? [],
})

export function TemplateEditorDialog({
  id,
  close,
  changed,
  readFailed,
}: {
  id: string
  close: () => void
  changed: () => void
  readFailed: boolean
}) {
  const query = useImageTemplateDetail(id)
  if (id !== 'new' && !query.data)
    return (
      <EditorDialog title={messages.editTemplate} dirty={false} busy={false} close={close}>
        <EditorBody>
          {query.isPending ? (
            <span role="status">{messages.loading}</span>
          ) : (
            <AdminError error={query.error?.message ?? ''} retry={() => void query.refetch()} />
          )}
        </EditorBody>
      </EditorDialog>
    )
  return (
    <TemplateEditor
      initial={id === 'new' ? undefined : query.data}
      close={close}
      changed={changed}
      readFailed={readFailed || (id !== 'new' && query.isError)}
    />
  )
}
function TemplateEditor({
  initial,
  close,
  changed,
  readFailed,
}: {
  initial?: ImageTemplateDetail
  close: () => void
  changed: () => void
  readFailed: boolean
}) {
  const confirmAction = useAppConfirmation()

  const [saved, setSaved] = useState(initial?.template)
  const [draft, setDraft] = useState(() => normalize(initial?.template.draft))
  const [order, setOrder] = useState(initial?.template.sortOrder ?? 0)
  const [revisions, setRevisions] = useState(initial?.revisions ?? [])
  const [busy, setBusy] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const dirty =
    JSON.stringify(draft) !== JSON.stringify(normalize(saved?.draft)) ||
    order !== (saved?.sortOrder ?? 0)
  const disabled = busy || blocked || readFailed
  const patch = (value: Partial<ImageTemplateDraft>) => {
    setDraft((previous) => ({ ...previous, ...value }))
    setNotice('')
  }
  function accept(row: ImageTemplateConfig) {
    setSaved(row)
    setDraft(normalize(row.draft))
    setOrder(row.sortOrder)
    setBlocked(false)
    setError('')
    changed()
  }
  async function write(action: 'save' | 'publish' | 'toggle') {
    if (disabled) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const row =
        action === 'save'
          ? await saveImageTemplate(saved?.id, {
              version: saved?.version ?? 0,
              sortOrder: order,
              draft: {
                ...draft,
                variables: (draft.variables ?? []).map((field) => ({
                  ...field,
                  options: field.options.filter((option) => option.trim()),
                })),
              },
            })
          : await publishImageTemplate(saved!.id, {
              version: saved!.version,
              ...(action === 'toggle' ? { enabled: !saved!.enabled } : {}),
            })
      accept(row)
      setNotice(
        action === 'save'
          ? messages.draftSaved
          : action === 'publish'
            ? messages.published
            : row.enabled
              ? messages.enabled
              : messages.disabled,
      )
      if (action === 'publish') {
        const detail = await getImageTemplateAdmin(row.id)
        setRevisions(detail.revisions)
      }
    } catch (cause) {
      setError(
        cause instanceof APIError && cause.status === 400
          ? messages.invalidTemplate
          : cause instanceof Error
            ? cause.message
            : messages.saveFailed,
      )
      setBlocked(!(cause instanceof APIError) || cause.status >= 500 || cause.status === 409)
    } finally {
      setBusy(false)
    }
  }
  async function reload() {
    if (!saved || busy || !(await confirmAction(messages.confirmReload))) return
    setBusy(true)
    try {
      const data = await getImageTemplateAdmin(saved.id)
      accept(data.template)
      setRevisions(data.revisions)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : messages.readFailed)
      setBlocked(true)
    } finally {
      setBusy(false)
    }
  }
  async function upload(file?: File) {
    if (!file || disabled) return
    setBusy(true)
    setError('')
    try {
      const asset = await uploadTemplateCover(file)
      patch({ previewUrl: asset.url })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : messages.uploadFailed)
    } finally {
      setBusy(false)
    }
  }
  return (
    <EditorDialog
      title={saved ? messages.editTemplate : messages.addTemplate}
      dirty={dirty}
      busy={busy}
      close={close}
    >
      <form
        method="post"
        className="flex min-h-0 flex-1 flex-col"
        onSubmit={(event) => {
          event.preventDefault()
          void write('save')
        }}
      >
        <EditorBody>
          <fieldset disabled={disabled} className="min-w-0">
            <div className="admin-cover-fields mb-3">
              {' '}
              <div className="grid content-start gap-1.5 text-xs text-soft">
                <span>{messages.cover}</span>
                <div className="flex min-h-32 flex-col items-center justify-center gap-2 rounded-menu bg-field p-2">
                  {draft.previewUrl && (
                    <img
                      src={templateCoverSrc(draft.previewUrl)}
                      alt={messages.templateCover}
                      className="h-24 w-full rounded-control object-contain"
                    />
                  )}
                  <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-[var(--radius-control)] border border-border bg-panel px-3 focus-within:ring-1 focus-within:ring-ring">
                    <Upload className="size-3.5" aria-hidden />
                    {messages.uploadCover}
                    <input
                      type="file"
                      aria-label={messages.uploadTemplateCover}
                      accept="image/png,image/jpeg,image/webp"
                      className="sr-only"
                      disabled={disabled}
                      onChange={(event) => {
                        void upload(event.target.files?.[0])
                        event.target.value = ''
                      }}
                    />
                  </label>
                </div>
              </div>
              <div>
                {' '}
                <AdminField>
                  {messages.name}
                  <Input
                    required
                    maxLength={80}
                    value={draft.name}
                    disabled={disabled}
                    onChange={(event) => patch({ name: event.target.value })}
                  />
                </AdminField>
                <div className="mb-4 grid gap-4 sm:grid-cols-2">
                  <ProductOption
                    label={messages.category}
                    value={draft.category}
                    options={templateCategories
                      .slice(1)
                      .map(([id, label]): [string, string] => [id, label])}
                    disabled={disabled}
                    onChange={(category) => patch({ category })}
                  />
                  <ProductOption
                    label={messages.generationMode}
                    value={draft.productTool ?? ''}
                    options={[
                      ['', messages.imageGeneration],
                      ...productTools.map((tool): [typeof tool.id, string] => [tool.id, tool.name]),
                    ]}
                    disabled={disabled}
                    onChange={(productTool) =>
                      patch({
                        productTool: productTool || undefined,
                        minReferences:
                          productTool === 'hot-seller-replicate' ? 2 : productTool ? 1 : 0,
                        maxReferences:
                          productTool === 'product-retouch' || productTool === 'product-recolor'
                            ? 1
                            : productTool && productTool !== 'hot-seller-replicate'
                              ? 3
                              : 4,
                      })
                    }
                  />
                </div>
              </div>
            </div>{' '}
            <AdminField>
              {messages.internalPrompt}
              <Textarea
                rows={5}
                value={draft.prompt}
                maxLength={4000}
                disabled={disabled}
                onChange={(event) => patch({ prompt: event.target.value })}
              />
            </AdminField>
            <TemplateVariablesEditor
              value={draft.variables ?? []}
              disabled={disabled}
              onChange={(variables) => patch({ variables })}
            />
            <AdminField>
              {messages.defaultPrompt}
              <Textarea
                rows={3}
                value={draft.defaultPrompt ?? ''}
                maxLength={3000}
                disabled={disabled}
                onChange={(event) => patch({ defaultPrompt: event.target.value })}
              />
            </AdminField>
            <div className="grid gap-x-4 sm:grid-cols-2">
              <AdminField>
                {messages.minReferences}
                <AdminNumber
                  value={draft.minReferences}
                  min={0}
                  max={4}
                  onChange={(minReferences) => patch({ minReferences })}
                />
              </AdminField>
              <AdminField>
                {messages.maxReferences}
                <AdminNumber
                  value={draft.maxReferences}
                  min={1}
                  max={4}
                  onChange={(maxReferences) => patch({ maxReferences })}
                />
              </AdminField>
              {!draft.productTool && (
                <AdminField>
                  {messages.defaultCount}
                  <AdminNumber
                    value={draft.defaultCount}
                    min={1}
                    max={4}
                    onChange={(defaultCount) => patch({ defaultCount })}
                  />
                </AdminField>
              )}
              <AdminField>
                {messages.sortOrder}
                <AdminNumber value={order} min={0} max={100000} onChange={setOrder} />
              </AdminField>
            </div>
            {!!revisions.length && (
              <AdminDisclosure
                title={
                  <>
                    <History className="size-3.5" />
                    {messages.publicationHistory}
                  </>
                }
              >
                <div className="mt-2 space-y-2">
                  {revisions.map((revision) => (
                    <div key={revision.revision} className="flex items-center gap-3">
                      {revision.snapshot.previewUrl && (
                        <img
                          src={templateCoverSrc(revision.snapshot.previewUrl)}
                          alt=""
                          className="rounded-admin-tile h-10 w-12 object-cover"
                        />
                      )}
                      <span className="flex-1">
                        {new Date(revision.publishedAt).toLocaleString('zh-CN')}
                      </span>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={disabled}
                        onClick={() => patch(normalize(revision.snapshot))}
                      >
                        {messages.restoreDraft}
                      </Button>
                    </div>
                  ))}
                </div>
              </AdminDisclosure>
            )}
          </fieldset>
          <FormError>{error || (readFailed ? messages.readBeforeSaving : '')}</FormError>
          {notice && <span role="status">{notice}</span>}
          {blocked && saved && (
            <Button variant="ghost" disabled={busy} onClick={() => void reload()}>
              <RefreshCw className="size-3.5" />
              {messages.reload}
            </Button>
          )}
        </EditorBody>
        <EditorFooter>
          <EditorCancel disabled={busy} />
          <Button
            variant="ghost"
            disabled={disabled || !dirty}
            onClick={() => {
              setDraft(normalize(saved?.draft))
              setOrder(saved?.sortOrder ?? 0)
            }}
          >
            {messages.undo}
          </Button>
          <Button variant="secondary" type="submit" disabled={disabled || (!dirty && !!saved)}>
            {messages.saveDraft}
          </Button>
          {saved && (
            <>
              <Button
                variant="secondary"
                disabled={disabled || dirty || !saved.published}
                onClick={() => void write('toggle')}
              >
                {saved.enabled ? messages.disable : messages.enable}
              </Button>
              <Button disabled={disabled || dirty} onClick={() => void write('publish')}>
                {messages.publish}
              </Button>
            </>
          )}
        </EditorFooter>
      </form>
    </EditorDialog>
  )
}
