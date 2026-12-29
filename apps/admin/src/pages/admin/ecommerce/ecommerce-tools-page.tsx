import { StatusBadge } from '@/pages/admin/components/status-badge'
import {
  AdminToolbar,
  AdminSearch,
  AdminTablePanel,
  AdminRefresh,
} from '@/pages/admin/components/list-layout'
import { useState, type FormEvent } from 'react'
import { Pencil, Settings2 } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { PrimaryButton } from '@opengencanvas/ui/components/ui/button'

import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRowHeader,
} from '@/components/ui/table'
import { Checkbox } from '@opengencanvas/ui/components/ui/beui/checkbox'
import { ToolModelPicker } from '@opengencanvas/ui/components/platform/tool-model-picker'
import { ToolParameter } from '@opengencanvas/ui/components/platform/tool-parameter'
import { ModelIcon } from '@opengencanvas/ui/components/icons/model-icon'
import { useEcommerceAdmin } from './hooks/use-ecommerce-admin'
import { ecommerceModelEligible } from '@opengencanvas/client/lib/product-set/configuration'
import { productTools } from '@opengencanvas/client/lib/product-set/tools'
import { selectModel, type ModelTemplate } from '@opengencanvas/client/lib/models/parameters'
import { APIError } from '@opengencanvas/client/services/api/auth'
import { saveEcommerceConfig } from '@opengencanvas/client/services/api/ecommerce'
import type { EcommerceConfig, EcommerceConfigInput } from '@opengencanvas/client/types/ecommerce'
import { AdminError } from '@/pages/admin/components/request-error'
import { AdminHeading } from '@/pages/admin/components/page-heading'
import {
  EditorBody,
  EditorDialog,
  EditorFooter,
  EditorCancel,
} from '@/pages/admin/components/editor-dialog'
import { SegmentedFilter } from '../components/segmented-filter'
import { workspaceMessages as w } from '@/i18n/messages/workspace'
import { AdminFieldGroup } from '@/pages/admin/components/form-fields'

export function EcommerceToolsPage() {
  const { query, saved } = useEcommerceAdmin()
  const [editing, setEditing] = useState<EcommerceConfig | null>(null)
  const [search, setSearch] = useState('')
  const [notice, setNotice] = useState('')
  const [state, setState] = useState('all')
  const matching = productTools.flatMap((tool) => {
    const row = query.data?.tools.find((item) => item.tool === tool.id)
    return row && `${tool.name} ${row.modelName}`.toLowerCase().includes(search.toLowerCase())
      ? [{ row, name: tool.name }]
      : []
  })
  const enabled = matching.filter(({ row }) => row.enabled && row.modelId).length
  const rows = matching.filter(
    ({ row }) => state === 'all' || Boolean(row.enabled && row.modelId) === (state === 'enabled'),
  )
  return (
    <>
      <AdminHeading title="电商功能配置">
        <AdminRefresh disabled={query.isFetching} onClick={() => void query.refetch()} />
      </AdminHeading>
      <AdminToolbar>
        <SegmentedFilter
          label={w.activation}
          value={state}
          onChange={setState}
          options={[
            { value: 'all', label: w.all, count: matching.length },
            { value: 'enabled', label: w.enabled, count: enabled },
            { value: 'inactive', label: w.inactive, count: matching.length - enabled },
          ]}
        />
        <div className="ms-auto max-sm:w-full">
          <AdminSearch
            aria-label="搜索电商功能"
            placeholder={w.searchFeature}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
      </AdminToolbar>
      <AdminError error={query.error?.message ?? ''} retry={() => void query.refetch()} />
      {notice && (
        <p role="status" className="mb-4 text-soft">
          {notice}
        </p>
      )}
      {(query.isPending || query.data) && (
        <AdminTablePanel
          label="电商功能配置"
          loading={query.isPending}
          empty={!rows.length}
          icon={Settings2}
        >
          <Table className="admin-stacked-table admin-feature-table">
            <TableHeader className="max-md:sr-only">
              <tr>
                <TableHead>功能</TableHead>
                <TableHead>模型</TableHead>
                <TableHead>状态</TableHead>

                <TableHead className="w-20 text-right">操作</TableHead>
              </tr>
            </TableHeader>
            <TableBody>
              {rows.map(({ row, name }) => {
                const model = query.data?.models.find((item) => item.id === row.modelId)
                return (
                  <tr key={row.tool}>
                    <TableRowHeader>
                      {name}
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        {w.version} {row.version}
                      </span>
                    </TableRowHeader>
                    <TableCell>
                      <span className="flex items-center gap-2">
                        {model && <ModelIcon className="size-5" model={model} />}
                        {row.modelName || '未配置'}
                      </span>
                    </TableCell>
                    <TableCell>
                      {!row.modelId ? (
                        <StatusBadge tone="neutral">未配置</StatusBadge>
                      ) : !row.enabled ? (
                        <StatusBadge tone="neutral">已停用</StatusBadge>
                      ) : !model ? (
                        <StatusBadge tone="error">模型不可用</StatusBadge>
                      ) : model.revision !== row.templateRevision ? (
                        <StatusBadge tone="warning">模型已更新</StatusBadge>
                      ) : (
                        <StatusBadge tone="success">已启用</StatusBadge>
                      )}
                    </TableCell>

                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`编辑 ${name}`}
                        disabled={query.isFetching || query.isError}
                        onClick={() => {
                          setNotice('')
                          setEditing(row)
                        }}
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                    </TableCell>
                  </tr>
                )
              })}
            </TableBody>
          </Table>
        </AdminTablePanel>
      )}
      {editing && query.data && (
        <EcommerceEditor
          key={`${editing.tool}:${editing.version}`}
          saved={editing}
          models={query.data.models}
          readFailed={query.isError}
          close={() => setEditing(null)}
          onSaved={() => {
            saved()
            setEditing(null)
            setNotice('已保存')
          }}
        />
      )}
    </>
  )
}

function EcommerceEditor({
  saved,
  models,
  close,
  onSaved,
  readFailed,
}: {
  saved: EcommerceConfig
  models: ModelTemplate[]
  close: () => void
  onSaved: () => void
  readFailed: boolean
}) {
  const [draft, setDraft] = useState<EcommerceConfigInput>(() => ({
    version: saved.version,
    enabled: saved.enabled,
    allowResolutionSelection: !!saved.allowResolutionSelection,
    modelId: saved.modelId,
    templateRevision: saved.templateRevision,
    parameters: { ...saved.parameters },
  }))
  const [busy, setBusy] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const [error, setError] = useState('')
  const choices = models.filter((model) => ecommerceModelEligible(model, saved.tool))
  const model = choices.find((item) => item.id === draft.modelId)
  const dirty =
    !!draft.allowResolutionSelection !== !!saved.allowResolutionSelection ||
    draft.enabled !== saved.enabled ||
    draft.modelId !== saved.modelId ||
    draft.templateRevision !== saved.templateRevision ||
    JSON.stringify(draft.parameters) !== JSON.stringify(saved.parameters)
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || blocked || readFailed || !dirty) return
    setBusy(true)
    setError('')
    try {
      await saveEcommerceConfig(saved.tool, draft)
      onSaved()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '保存失败')
      if (!(cause instanceof APIError) || cause.status !== 400) setBlocked(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <EditorDialog
      title={productTools.find((item) => item.id === saved.tool)?.name ?? saved.tool}
      dirty={dirty}
      busy={busy}
      close={close}
    >
      <form method="post" onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
        <EditorBody className="space-y-4">
          <div className="space-y-2">
            <span>模型</span>
            <ToolModelPicker
              models={choices}
              model={model}
              disabled={busy || blocked}
              contentClassName="z-[110]"
              onSelect={(next) =>
                setDraft((previous) => ({
                  ...previous,
                  modelId: next.id,
                  allowResolutionSelection: false,
                  templateRevision: next.revision,
                  parameters: selectModel(undefined, next).parameters,
                }))
              }
            />
          </div>
          {draft.modelId && !model && <FormError>已绑定模型不可用：{saved.modelName}</FormError>}
          {model && model.revision !== draft.templateRevision && (
            <Button
              type="button"
              variant="ghost"
              disabled={busy || blocked}
              onClick={() =>
                setDraft((previous) => ({
                  ...previous,
                  templateRevision: model.revision,
                  allowResolutionSelection: false,
                  parameters: selectModel(undefined, model).parameters,
                }))
              }
            >
              使用当前模型配置
            </Button>
          )}
          <div className="flex min-h-8 items-center gap-3 rounded-control bg-field px-3 py-2">
            <Checkbox
              label="启用"
              checked={draft.enabled}
              disabled={busy || blocked || !draft.modelId}
              onCheckedChange={(checked) =>
                setDraft((previous) => ({ ...previous, enabled: checked === true }))
              }
            />
          </div>
          {model && (
            <AdminFieldGroup title="默认参数">
              <div className="flex flex-wrap gap-3">
                {model.fields.map((field) => (
                  <ToolParameter
                    key={field.key}
                    field={field}
                    value={draft.parameters[field.key]}
                    disabled={busy || blocked}
                    contentClassName="z-[110]"
                    onChange={(value) =>
                      setDraft((previous) => ({
                        ...previous,
                        parameters: { ...previous.parameters, [field.key]: value },
                      }))
                    }
                  />
                ))}
              </div>
              {saved.tool === 'product-set' &&
                model.fields.some(
                  (field) =>
                    field.key === 'resolution' &&
                    field.kind === 'choices' &&
                    field.options.length > 1,
                ) && (
                  <Checkbox
                    label="允许用户选择分辨率"
                    checked={!!draft.allowResolutionSelection}
                    disabled={busy || blocked}
                    onCheckedChange={(checked) =>
                      setDraft((previous) => ({
                        ...previous,
                        allowResolutionSelection: checked === true,
                      }))
                    }
                  />
                )}
            </AdminFieldGroup>
          )}
          {draft.modelId && (
            <Button
              type="button"
              variant="ghost"
              disabled={busy || blocked}
              onClick={() =>
                setDraft((previous) => ({
                  ...previous,
                  modelId: null,
                  allowResolutionSelection: false,
                  templateRevision: '',
                  parameters: {},
                  enabled: false,
                }))
              }
            >
              清除模型
            </Button>
          )}
          <FormError>{readFailed ? '配置读取失败，请重新载入' : error}</FormError>
        </EditorBody>
        <EditorFooter>
          <EditorCancel disabled={busy} />
          <PrimaryButton
            disabled={busy || blocked || readFailed || !dirty || (draft.enabled && !model)}
          >
            {busy ? '保存中…' : '保存'}
          </PrimaryButton>
        </EditorFooter>
      </form>
    </EditorDialog>
  )
}
