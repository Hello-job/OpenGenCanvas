import { MessagesSquare, Brain, Layers, Pencil } from 'lucide-react'
import { SettingsOverview } from '../components/overview'
import { AdminRefresh } from '@/pages/admin/components/list-layout'
import { ProviderIcon } from '@/components/icons/provider-icon'
import { ModelIcon } from '@opengencanvas/ui/components/icons/model-icon'
import { statusOptionIcon } from '@/pages/admin/components/option-icons'
import { useRef, useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Input } from '@/components/ui/beui/input'
import { FormSelect as Select } from '@/components/ui/form-select'
import { useAgentMemory } from './hooks/use-agent-memory'
import { useModelAdmin } from '@/pages/admin/model-management/hooks/use-model-admin'
import { APIError } from '@opengencanvas/client/services/api/auth'
import { saveMemorySetting, type MemorySetting } from './services/agent-memory'
import type { Connection, Published } from '@/pages/admin/model-management/types'
import { AdminError } from '@/pages/admin/components/request-error'
import { AdminField } from '@/pages/admin/components/form-fields'
import { AdminHeading } from '@/pages/admin/components/page-heading'
import {
  EditorDialog,
  EditorBody,
  EditorFooter,
  EditorCancel,
} from '@/pages/admin/components/editor-dialog'

export function AgentMemoryPage() {
  const query = useAgentMemory()
  const models = useModelAdmin()
  const [editing, setEditing] = useState(false)
  const [notice, setNotice] = useState('')
  const data = models.query.data
  const ready = !!query.data && !query.isError && !query.isFetching && models.writable
  const saved = query.data
  const extractionModel = data?.models.find((model) => model.id === saved?.extractionModelId)
  const loading = query.isPending || models.query.isPending
  const rows =
    saved && data
      ? [
          { label: '会话压缩', overview: true, icon: MessagesSquare, value: 'Pi · 自动' },
          {
            label: '跨对话记忆',
            overview: true,
            icon: Brain,
            value: saved.enabled ? '已启用' : '未启用',
          },
          {
            label: '记忆提取模型',
            value: extractionModel ? (
              <span className="flex items-center gap-2">
                <ModelIcon model={extractionModel} />
                {extractionModel.name}
              </span>
            ) : (
              '未配置'
            ),
          },
          { label: 'Embedding 模型', value: saved.embeddingModel || '未配置' },
          { label: '向量维度', overview: true, icon: Layers, value: saved.embeddingDimensions },
          {
            label: '平台向量成本 / 百万 Token',
            value: saved.embeddingCost ? saved.embeddingCurrency + ' ' + saved.embeddingCost : '—',
          },
        ]
      : []
  return (
    <>
      <AdminHeading title="Agent 记忆">
        <AdminRefresh
          disabled={query.isFetching || models.query.isFetching}
          onClick={() => {
            void query.refetch()
            void models.query.refetch()
          }}
        />
        <Button
          disabled={!ready}
          onClick={() => {
            setNotice('')
            setEditing(true)
          }}
        >
          <Pencil className="size-3.5" aria-hidden />
          编辑
        </Button>
      </AdminHeading>
      <AdminError error={query.error?.message ?? models.query.error?.message ?? ''} />
      {notice && (
        <p role="status" className="mb-4 text-sm text-muted-foreground">
          {notice}
        </p>
      )}
      {(loading || (saved && data)) && (
        <SettingsOverview label="记忆配置" rows={rows} loading={loading} />
      )}
      {editing && saved && data && (
        <MemoryEditor
          initial={saved}
          writable={ready}
          readError={query.error?.message ?? models.query.error?.message ?? ''}
          connections={data.connections}
          models={data.models.filter((model) => !!model.chatConfig)}
          close={() => setEditing(false)}
          saved={() => {
            setEditing(false)
            setNotice('已保存，新对话请求生效')
          }}
        />
      )}
    </>
  )
}

function MemoryEditor({
  initial,
  writable,
  readError,
  connections,
  models,
  close,
  saved,
}: {
  initial: MemorySetting
  writable: boolean
  readError: string
  connections: Connection[]
  models: Published[]
  close: () => void
  saved: () => void
}) {
  const [draft, setDraft] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [error, setError] = useState('')
  const sending = useRef(false)
  const client = useQueryClient()
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial)
  const change = <K extends keyof MemorySetting>(key: K, value: MemorySetting[K]) =>
    setDraft({ ...draft, [key]: value })
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (sending.current || conflict || !writable) return
    sending.current = true
    setBusy(true)
    setError('')
    try {
      const result = await saveMemorySetting(draft)
      client.setQueryData(['agent-memory-setting'], result)
      saved()
    } catch (e) {
      if (e instanceof APIError && e.status === 409) setConflict(true)
      setError(
        e instanceof APIError && e.status === 409
          ? '配置已更新，请取消编辑并重新载入'
          : e instanceof Error
            ? e.message
            : '保存失败',
      )
    } finally {
      sending.current = false
      setBusy(false)
    }
  }
  return (
    <EditorDialog title="记忆配置" dirty={dirty} busy={busy} close={close}>
      <form method="post" onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
        <EditorBody>
          <fieldset disabled={busy || conflict || !writable} className="min-w-0">
            <AdminError error={readError || error} />
            <div className="admin-field-pair">
              <AdminField>
                跨对话记忆
                <Select
                  value={draft.enabled ? 'enabled' : 'disabled'}
                  onValueChange={(nextValue) => change('enabled', nextValue === 'enabled')}
                  aria-label="跨对话记忆"
                  renderOptionIcon={statusOptionIcon}
                >
                  <option value="disabled">停用</option>
                  <option value="enabled">启用</option>
                </Select>
              </AdminField>
              <AdminField>
                记忆提取模型
                <Select
                  required={draft.enabled}
                  value={draft.extractionModelId}
                  onValueChange={(nextValue) => change('extractionModelId', nextValue)}
                  aria-label="记忆提取模型"
                  renderOptionIcon={(value) => (
                    <ModelIcon model={models.find((item) => item.id === value)} />
                  )}
                >
                  <option value="">选择模型</option>
                  {models.map((m) => (
                    <option key={m.id} value={m.id} disabled={!m.enabled}>
                      {m.name}
                      {m.enabled ? '' : '（已停用）'}
                    </option>
                  ))}
                </Select>
              </AdminField>
              <AdminField>
                Embedding 连接
                <Select
                  required={draft.enabled}
                  value={draft.embeddingConnectionId}
                  onValueChange={(nextValue) => change('embeddingConnectionId', nextValue)}
                  aria-label="Embedding 连接"
                  renderOptionIcon={(value) => (
                    <ProviderIcon
                      provider={connections.find((item) => item.id === value)?.provider}
                    />
                  )}
                >
                  <option value="">选择连接</option>
                  {connections.map((c) => (
                    <option key={c.id} value={c.id} disabled={!c.enabled}>
                      {c.name}
                      {c.enabled ? '' : '（已停用）'}
                    </option>
                  ))}
                </Select>
              </AdminField>
              <AdminField>
                Embedding 模型
                <Input
                  required={draft.enabled}
                  maxLength={256}
                  value={draft.embeddingModel}
                  onChange={(e) => change('embeddingModel', e.target.value)}
                />
              </AdminField>
            </div>
            <div className="admin-field-trio">
              <AdminField>
                输出向量维度
                <Input
                  type="number"
                  required
                  min={1}
                  max={4096}
                  step={1}
                  value={draft.embeddingDimensions}
                  onChange={(e) => change('embeddingDimensions', e.target.valueAsNumber)}
                />
              </AdminField>
              <AdminField>
                向量采购币种
                <Select
                  aria-label="向量采购币种"
                  value={draft.embeddingCurrency ?? 'CNY'}
                  onValueChange={(v) => change('embeddingCurrency', v === 'USD' ? 'USD' : 'CNY')}
                >
                  <option value="CNY">人民币</option>
                  <option value="USD">美元</option>
                </Select>
              </AdminField>
              <AdminField>
                平台向量成本 / 百万 Token
                <Input
                  inputMode="decimal"
                  value={draft.embeddingCost ?? ''}
                  onChange={(e) => change('embeddingCost', e.target.value)}
                />
              </AdminField>
            </div>
            <p className="rounded-control bg-field p-3 text-xs text-muted-foreground">
              启用后，提取和检索会产生模型调用费用。保存配置不会调用模型。
            </p>
          </fieldset>
        </EditorBody>
        <EditorFooter>
          <EditorCancel disabled={busy} />
          <Button type="submit" disabled={busy || conflict || !writable || !dirty}>
            {busy ? '保存中…' : '保存'}
          </Button>
        </EditorFooter>
      </form>
    </EditorDialog>
  )
}
