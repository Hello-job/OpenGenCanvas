import { modelFlow as flow } from '@/i18n/messages/model-flow'
import { modelSaveError } from '../../services/model-admin'
import { ErrorToast } from '@opengencanvas/ui/components/ui/toast-provider'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { providerOptionIcon } from '@/pages/admin/components/option-icons'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Checkbox } from '@opengencanvas/ui/components/ui/beui/checkbox'
import { useState, type FormEvent } from 'react'
import { cn } from '@opengencanvas/ui/lib/utils'
import { Plus, Trash2 } from 'lucide-react'
import { Input } from '@/components/ui/beui/input'
import { FormSelect as Select } from '@/components/ui/form-select'
import { PrimaryButton } from '@opengencanvas/ui/components/ui/button'
import {
  AdminDisclosure,
  AdminField,
  AdminNumber,
  AdminSection,
} from '@/pages/admin/components/form-fields'
import {
  EditorDialog,
  EditorBody,
  EditorCancel,
  EditorFooter,
} from '@/pages/admin/components/editor-dialog'
import type { Connection, ConnectionInput } from '../../types'
import { providers } from '../../constants/providers'

export function ConnectionEditor({
  connection,
  busy,
  writable,
  close,
  reload,
  save,
}: {
  connection?: Connection
  busy: boolean
  writable: boolean
  close: () => void
  reload: () => Promise<void>
  save: (input: ConnectionInput, addModel: boolean) => Promise<void>
}) {
  const confirmAction = useAppConfirmation()

  const initial = {
    name: connection?.name ?? '',
    provider: connection?.provider ?? ('openai-compatible' as ConnectionInput['provider']),
    newApiReceipts: connection?.newApiReceipts ?? false,
    apiKey: '',
    baseUrl: connection?.baseUrl ?? '',
    enabled: connection?.enabled ?? true,
    requestTimeoutSeconds: connection?.requestTimeoutSeconds ?? 120,
    concurrencyLimit: connection?.concurrencyLimit ?? 2,
    headers: (connection?.headers ?? []).map((h) => ({ name: h.name, value: '' })),
  }
  const [draft, setDraft] = useState(initial),
    [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [saveBlocked, setSaveBlocked] = useState(false)
  const newEndpoint =
    !!connection && draft.baseUrl.trim().replace(/\/+$/, '') !== connection.baseUrl
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial)
  const change = <K extends keyof typeof draft>(key: K, value: (typeof draft)[K]) =>
    setDraft((d) => ({ ...d, [key]: value }))
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!writable || busy || saveBlocked) return
    setAttempt((value) => value + 1)
    setError('')
    if (newEndpoint && draft.headers.some((header) => !header.value.trim())) {
      setError('地址已修改，请重新填写或移除已保存的请求头')
      return
    }
    try {
      if (
        connection?.affectedModels?.length &&
        !(await confirmAction({
          title: '保存修改？',
          description: '受影响的前台模型　' + connection.affectedModels.join('、'),
          confirmLabel: '保存',
          cancelLabel: '取消',
        }))
      )
        return
      const addModel =
        !connection &&
        draft.enabled &&
        (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'add'
      await save({ ...draft, version: connection?.version ?? 0 }, addModel)
    } catch (cause) {
      const failure = modelSaveError(cause, !!connection)
      setError(failure.message)
      setSaveBlocked(failure.blocked)
    }
  }
  const f = 'mb-0'
  const rename = (index: number, patch: Partial<{ name: string; value: string }>) =>
    change(
      'headers',
      draft.headers.map((h, i) => (i === index ? { ...h, ...patch } : h)),
    )
  return (
    <EditorDialog
      title={connection ? '编辑渠道' : '添加渠道'}
      size="lg"
      dirty={dirty}
      busy={busy}
      close={close}
    >
      <form
        method="post"
        onSubmit={(event) => void submit(event)}
        className="flex min-h-0 flex-1 flex-col"
      >
        <EditorBody className="grid content-start gap-4">
          <fieldset disabled={busy} className="m-0 grid min-w-0 gap-4 border-0 p-0">
            <AdminSection title="基本信息">
              <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
                <AdminField className={f}>
                  名称
                  <Input
                    name="connectionName"
                    required
                    maxLength={100}
                    value={draft.name}
                    onChange={(e) => change('name', e.target.value)}
                  />
                </AdminField>
                <AdminField className={f}>
                  渠道类型
                  <Select
                    aria-label="渠道类型"
                    value={draft.provider}
                    disabled={!!connection}
                    renderOptionIcon={providerOptionIcon}
                    onValueChange={(value) =>
                      change('provider', value as ConnectionInput['provider'])
                    }
                  >
                    {Object.entries(providers).map(([id, provider]) => (
                      <option key={id} value={id}>
                        {provider.name}
                      </option>
                    ))}
                  </Select>
                </AdminField>
                <AdminField className={cn(f, 'sm:col-span-2')}>
                  API 地址
                  <Input
                    name="baseUrl"
                    type="url"
                    required
                    maxLength={500}
                    placeholder="https://api.example.com/v1"
                    spellCheck={false}
                    autoCapitalize="none"
                    value={draft.baseUrl}
                    onChange={(e) => change('baseUrl', e.target.value)}
                  />
                </AdminField>
                <AdminField className={cn(f, 'sm:col-span-2')}>
                  API Key
                  <Input
                    name="apiKey"
                    type="password"
                    autoComplete="new-password"
                    required={!connection || newEndpoint || (draft.enabled && !connection.hasKey)}
                    maxLength={4096}
                    value={draft.apiKey}
                    placeholder={
                      newEndpoint
                        ? '地址已修改，请填写密钥'
                        : connection?.hasKey
                          ? '已配置，留空保留'
                          : ''
                    }
                    onChange={(e) => change('apiKey', e.target.value)}
                  />
                </AdminField>
                <Checkbox
                  className="min-h-8 sm:col-span-2"
                  label="启用渠道"
                  checked={draft.enabled}
                  onCheckedChange={(checked) => change('enabled', checked)}
                />
              </div>
            </AdminSection>
            <AdminDisclosure title={flow.advanced}>
              <div className="grid gap-6">
                <AdminSection title="运行参数">
                  <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
                    <Checkbox
                      className="min-h-8 sm:col-span-2"
                      label="读取 New API 消费回执"
                      checked={draft.newApiReceipts}
                      onCheckedChange={(checked) => change('newApiReceipts', checked)}
                    />
                    <AdminField className={f}>
                      请求超时（秒）
                      <AdminNumber
                        min={10}
                        max={600}
                        value={draft.requestTimeoutSeconds}
                        onChange={(value) => change('requestTimeoutSeconds', value)}
                      />
                    </AdminField>
                    <AdminField className={f}>
                      连接并发
                      <AdminNumber
                        min={1}
                        max={32}
                        value={draft.concurrencyLimit}
                        onChange={(value) => change('concurrencyLimit', value)}
                      />
                    </AdminField>
                  </div>
                </AdminSection>
                <AdminSection
                  title="请求头"
                  action={
                    <Button
                      variant="ghost"
                      size="sm"
                      type="button"
                      disabled={draft.headers.length >= 16}
                      onClick={() => change('headers', [...draft.headers, { name: '', value: '' }])}
                    >
                      <Plus size={14} />
                      添加请求头
                    </Button>
                  }
                >
                  {draft.headers.length > 0 && (
                    <div className="grid gap-2">
                      {draft.headers.map((header, index) => (
                        <div className="flex gap-2 [&_input]:min-w-0 [&_input]:flex-1" key={index}>
                          <Input
                            aria-label={`请求头 ${index + 1} 名称`}
                            placeholder="X-Header"
                            required
                            value={header.name}
                            maxLength={64}
                            onChange={(e) => rename(index, { name: e.target.value })}
                          />
                          <Input
                            aria-label={`请求头 ${index + 1} 值`}
                            type="password"
                            autoComplete="new-password"
                            placeholder={
                              connection?.headers.some((h) => h.name === header.name.toLowerCase())
                                ? '留空保留'
                                : '值'
                            }
                            maxLength={1024}
                            value={header.value}
                            onChange={(e) => rename(index, { value: e.target.value })}
                          />
                          <Button
                            variant="ghost"
                            size="icon"
                            type="button"
                            aria-label={`移除请求头 ${index + 1}`}
                            onClick={() =>
                              change(
                                'headers',
                                draft.headers.filter((_, i) => i !== index),
                              )
                            }
                          >
                            <Trash2 size={14} />
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </AdminSection>
              </div>
            </AdminDisclosure>
          </fieldset>
          <ErrorToast key={attempt} message={error} />
        </EditorBody>
        <EditorFooter>
          <EditorCancel disabled={busy} />
          {connection && saveBlocked ? (
            <PrimaryButton
              type="button"
              disabled={busy}
              onClick={async () => {
                if (!dirty || (await confirmAction('放弃当前修改并读取最新配置？')))
                  void reload().then(
                    () => {
                      setDraft(initial)
                      setSaveBlocked(false)
                      setError('')
                    },
                    (cause) => setError(cause instanceof Error ? cause.message : '重新载入失败'),
                  )
              }}
            >
              读取最新配置
            </PrimaryButton>
          ) : !connection && draft.enabled ? (
            <>
              <Button
                type="submit"
                variant="secondary"
                disabled={busy || !writable || saveBlocked || !dirty}
              >
                保存
              </Button>
              <PrimaryButton
                type="submit"
                value="add"
                disabled={busy || !writable || saveBlocked || !dirty}
              >
                {busy ? '保存中…' : flow.saveAdd}
              </PrimaryButton>
            </>
          ) : (
            <PrimaryButton type="submit" disabled={busy || !writable || saveBlocked || !dirty}>
              {busy ? '保存中…' : '保存'}
            </PrimaryButton>
          )}
        </EditorFooter>
      </form>
    </EditorDialog>
  )
}
