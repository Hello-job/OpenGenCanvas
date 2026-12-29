import { HardDrive, Activity, History, Pencil, PlugZap } from 'lucide-react'
import { SettingsOverview } from '../components/overview'
import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { AdminRefresh } from '@/pages/admin/components/list-layout'
import { providerOptionIcon } from '@/pages/admin/components/option-icons'
import { ProviderIcon } from '@/components/icons/provider-icon'
import { useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { PrimaryButton } from '@opengencanvas/ui/components/ui/button'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { Input } from '@/components/ui/beui/input'
import { FormSelect as Select } from '@/components/ui/form-select'
import { usePlatformSetting } from './hooks/use-platform-setting'
import { APIError, apiErrorMessage } from '@opengencanvas/client/services/api/auth'
import { saveStorage, testStorage } from './services/platform-settings'
import type { StorageInput, StorageSetting } from './types'
import { AdminError } from '@/pages/admin/components/request-error'
import { AdminHeading } from '@/pages/admin/components/page-heading'
import {
  EditorDialog,
  EditorBody,
  EditorFooter,
  EditorCancel,
} from '@/pages/admin/components/editor-dialog'

const providerNames = { local: '本地', oss: '阿里云 OSS', cos: '腾讯云 COS' }

export function StorageSettingsPage() {
  const query = usePlatformSetting('storage')
  const client = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [testing, setTesting] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const writable = !!query.data && !query.isError && !query.isFetching && !testing
  const saved = query.data
  const rows = saved
    ? [
        {
          label: '存储方式',
          overview: true,
          icon: HardDrive,
          value: (
            <span className="flex items-center gap-2">
              <ProviderIcon provider={saved.provider} />
              {providerNames[saved.provider]}
            </span>
          ),
        },
        ...(saved.provider === 'local'
          ? [{ label: '本地目录', value: saved.localPath }]
          : [
              { label: 'Region', value: saved.region },
              { label: 'Bucket', value: saved.bucket },
              { label: 'Endpoint', value: saved.endpoint },
              { label: '路径前缀', value: saved.pathPrefix },
              {
                label: '访问凭据',
                value: saved.hasAccessKeyId && saved.hasAccessKeySecret ? '已配置' : '未配置',
              },
              { label: '传输超时', value: `${saved.transferTimeoutSeconds} 秒` },
            ]),
        {
          label: '连接测试',
          overview: true,
          icon: Activity,
          value: (
            <span role="status">
              {saved.lastTestedAt ? (saved.lastTestOK ? '通过' : '未通过') : '未测试'}
            </span>
          ),
        },
        { label: '配置版本', overview: true, icon: History, value: saved.version },
      ]
    : []
  async function test() {
    if (!query.data || !writable) return
    setTesting(true)
    setError('')
    setNotice('')
    try {
      const result = await testStorage(query.data.version)
      client.setQueryData(['platform-setting', 'storage'], result)
      if (!result.lastTestOK) setError(apiErrorMessage(result.lastTestError))
    } catch (e) {
      setError(e instanceof Error ? e.message : '连接测试失败')
    } finally {
      setTesting(false)
    }
  }
  return (
    <>
      <AdminHeading title="存储服务">
        <AdminRefresh
          disabled={testing || query.isFetching}
          onClick={() => {
            setError('')
            setNotice('')
            void query.refetch()
          }}
        />
        <Button variant="secondary" disabled={!writable} onClick={() => void test()}>
          <PlugZap size={14} />
          {testing ? '测试中…' : '连接测试'}
        </Button>
        <PrimaryButton
          type="button"
          disabled={!writable}
          onClick={() => {
            setNotice('')
            setEditing(true)
          }}
        >
          <Pencil size={14} />
          编辑
        </PrimaryButton>
      </AdminHeading>
      <AdminError
        error={error || query.error?.message || ''}
        retry={testing ? undefined : () => void query.refetch()}
      />
      {notice && (
        <p role="status" className="mb-4 text-soft">
          {notice}
        </p>
      )}
      {(query.isPending || saved) && (
        <SettingsOverview label="存储配置" rows={rows} loading={query.isPending} />
      )}
      {editing && query.data && (
        <StorageEditor
          saved={query.data}
          close={() => setEditing(false)}
          onSaved={(result) => {
            client.setQueryData(['platform-setting', 'storage'], result)
            setEditing(false)
            setError('')
            setNotice('已保存。用于新上传和新任务；历史素材保留原存储位置。')
          }}
        />
      )}
    </>
  )
}

function StorageEditor({
  saved,
  close,
  onSaved,
}: {
  saved: StorageSetting
  close: () => void
  onSaved: (value: StorageSetting) => void
}) {
  const initial: StorageInput = {
    version: saved.version,
    provider: saved.provider,
    region: saved.region,
    bucket: saved.bucket,
    pathPrefix: saved.pathPrefix,
    transferTimeoutSeconds: saved.transferTimeoutSeconds,
    accessKeyId: '',
    accessKeySecret: '',
  }
  const [draft, setDraft] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const [error, setError] = useState('')
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial)
  const cloud = draft.provider !== 'local'
  const existing = draft.provider === saved.provider
  const encryptionMissing = cloud && !saved.encryptionConfigured
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || blocked || !dirty || encryptionMissing) return
    setBusy(true)
    setError('')
    try {
      onSaved(await saveStorage(draft))
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存失败')
      if (!(e instanceof APIError) || e.status !== 400) setBlocked(true)
    } finally {
      setBusy(false)
    }
  }
  const set = <K extends keyof StorageInput>(key: K, value: StorageInput[K]) =>
    setDraft((current) => ({ ...current, [key]: value }))
  return (
    <EditorDialog title="存储服务" dirty={dirty} busy={busy} close={close}>
      <form method="post" onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
        <EditorBody>
          <fieldset
            disabled={busy || blocked}
            className="admin-storage-fields grid min-w-0 gap-4 [&_label]:grid [&_label]:min-w-0 [&_label]:gap-1.5"
          >
            <label>
              存储方式
              <Select
                value={draft.provider}
                onValueChange={(nextValue) => {
                  const provider = nextValue as StorageInput['provider']
                  setDraft({
                    ...draft,
                    provider,
                    region:
                      provider === saved.provider
                        ? saved.region
                        : provider === 'oss'
                          ? 'cn-hangzhou'
                          : provider === 'cos'
                            ? 'ap-guangzhou'
                            : '',
                    bucket: provider === saved.provider ? saved.bucket : '',
                    accessKeyId: '',
                    accessKeySecret: '',
                  })
                }}
                aria-label="存储方式"
                renderOptionIcon={providerOptionIcon}
              >
                <option value="local">本地</option>
                <option value="oss">阿里云 OSS</option>
                <option value="cos">腾讯云 COS</option>
              </Select>
            </label>
            {cloud ? (
              <div className="admin-field-pair gap-y-4">
                <label>
                  Region
                  <Input
                    value={draft.region}
                    required
                    maxLength={64}
                    onChange={(event) => set('region', event.target.value)}
                  />
                </label>
                <label>
                  Bucket
                  <Input
                    value={draft.bucket}
                    required
                    maxLength={63}
                    placeholder={draft.provider === 'cos' ? 'bucket-appid' : 'bucket'}
                    onChange={(event) => set('bucket', event.target.value)}
                  />
                </label>
                <label>
                  {draft.provider === 'cos' ? 'SecretId' : 'AccessKey ID'}
                  <Input
                    type="password"
                    autoComplete="new-password"
                    value={draft.accessKeyId}
                    maxLength={256}
                    required={!existing || !saved.hasAccessKeyId}
                    placeholder={existing && saved.hasAccessKeyId ? '已配置，留空保留' : ''}
                    onChange={(event) => set('accessKeyId', event.target.value)}
                  />
                </label>
                <label>
                  {draft.provider === 'cos' ? 'SecretKey' : 'AccessKey Secret'}
                  <Input
                    type="password"
                    autoComplete="new-password"
                    value={draft.accessKeySecret}
                    maxLength={512}
                    required={!existing || !saved.hasAccessKeySecret}
                    placeholder={existing && saved.hasAccessKeySecret ? '已配置，留空保留' : ''}
                    onChange={(event) => set('accessKeySecret', event.target.value)}
                  />
                </label>
                <label>
                  路径前缀
                  <Input
                    value={draft.pathPrefix}
                    required
                    maxLength={128}
                    onChange={(event) => set('pathPrefix', event.target.value)}
                  />
                </label>
                <label>
                  传输超时（秒）
                  <Input
                    type="number"
                    value={draft.transferTimeoutSeconds}
                    min={10}
                    max={600}
                    required
                    step={1}
                    onChange={(event) => {
                      if (Number.isFinite(event.target.valueAsNumber))
                        set('transferTimeoutSeconds', event.target.valueAsNumber)
                    }}
                  />
                </label>
              </div>
            ) : (
              <label>
                本地目录
                <Tooltip content="由部署环境 LOCAL_STORAGE_PATH 配置">
                  <Input readOnly value={saved.localPath} />
                </Tooltip>
              </label>
            )}
            {encryptionMissing && <Alert>请先配置服务端 MODEL_ENCRYPTION_KEY。</Alert>}
            <FormError>{error}</FormError>
            {blocked && <Alert>请关闭编辑并重新载入，核对服务端版本后再修改。</Alert>}
          </fieldset>
        </EditorBody>
        <EditorFooter>
          <EditorCancel disabled={busy} />
          <PrimaryButton disabled={busy || blocked || !dirty || encryptionMissing}>
            {busy ? '保存中…' : '保存'}
          </PrimaryButton>
        </EditorFooter>
      </form>
    </EditorDialog>
  )
}
