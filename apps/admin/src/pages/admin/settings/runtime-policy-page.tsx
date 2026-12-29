import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { formatCredits } from '@opengencanvas/client/lib/credits/amount'
import { billingMessages } from '../../../i18n/messages/billing'
import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { AdminTablePanel, AdminRefresh } from '@/pages/admin/components/list-layout'
import { useId, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Info, Pencil } from 'lucide-react'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { PrimaryButton } from '@opengencanvas/ui/components/ui/button'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { FormSelect } from '@/components/ui/form-select'
import { billingModeLabels } from '@opengencanvas/client/lib/credits/execution'
import { Input } from '@/components/ui/beui/input'

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRowHeader,
} from '@/components/ui/table'
import { policySections, policyFieldValue, type PolicySection } from './constants/runtime-policy'
import { usePlatformSetting } from './hooks/use-platform-setting'
import { APIError } from '@opengencanvas/client/services/api/auth'
import { getBillingImpact, saveRuntimePolicy } from './services/platform-settings'
import type { RuntimePolicySetting } from './types'
import { AdminError } from '@/pages/admin/components/request-error'
import { AdminHeading } from '@/pages/admin/components/page-heading'
import {
  EditorDialog,
  EditorBody,
  EditorFooter,
  EditorCancel,
} from '@/pages/admin/components/editor-dialog'

export function RuntimePolicyPage() {
  const query = usePlatformSetting('runtime-policy')
  const client = useQueryClient()
  const [section, setSection] = useState<PolicySection | null>(null)
  const [notice, setNotice] = useState('')
  const saved = query.data
  return (
    <>
      <AdminHeading title="资源与运行策略">
        <AdminRefresh disabled={query.isFetching} onClick={() => void query.refetch()} />
      </AdminHeading>
      <AdminError error={query.error?.message ?? ''} retry={() => void query.refetch()} />
      {notice && (
        <p role="status" className="mb-4 text-soft">
          {notice}
        </p>
      )}
      {(query.isPending || saved) && (
        <AdminTablePanel
          label="资源与运行策略"
          loading={query.isPending}
          footer={
            saved && (
              <div className="px-1 py-2 text-muted-foreground tabular-nums">
                版本 {saved.version}
              </div>
            )
          }
        >
          <Table className="table-fixed whitespace-normal">
            <TableHeader>
              <tr>
                <TableHead className="w-28 sm:w-48">配置</TableHead>
                <TableHead>当前值</TableHead>
                <TableHead className="w-16 text-right sm:w-20">操作</TableHead>
              </tr>
            </TableHeader>
            <TableBody>
              {saved &&
                policySections.map((item) => (
                  <tr key={item.id}>
                    <TableRowHeader className="py-3">{item.label}</TableRowHeader>
                    <TableCell className="py-3">
                      {item.id === 'billing' &&
                        billingModeLabels[saved.policy.creditBillingMode ?? 'shadow']}
                      {item.fields.length > 0 && (
                        <dl className="grid gap-2">
                          {item.fields
                            .filter((field) => !field.advanced)
                            .map((field) => (
                              <div
                                key={field.name}
                                className="grid grid-cols-1 gap-x-3 gap-y-1 sm:grid-cols-[minmax(8rem,35%)_1fr]"
                              >
                                <dt className="text-muted-foreground">{field.label}</dt>
                                <dd className="font-medium wrap-anywhere text-foreground tabular-nums">
                                  {policyFieldValue(saved.policy, field)} {field.unit}
                                </dd>
                              </div>
                            ))}
                        </dl>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`编辑 ${item.label}`}
                        disabled={query.isError || query.isFetching}
                        onClick={() => {
                          setNotice('')
                          setSection(item)
                        }}
                      >
                        <Pencil size={14} />
                      </Button>
                    </TableCell>
                  </tr>
                ))}
            </TableBody>
          </Table>
        </AdminTablePanel>
      )}
      {section && saved && (
        <PolicyEditor
          key={`${section.id}:${saved.version}`}
          section={section}
          saved={saved}
          close={() => setSection(null)}
          onSaved={(value) => {
            client.setQueryData(['platform-setting', 'runtime-policy'], value)
            setSection(null)
            setNotice(
              section.id === 'billing'
                ? '计费模式已保存，新任务立即生效。'
                : '已保存。任务预算用于新任务；Worker 数需重启服务。',
            )
          }}
        />
      )}
    </>
  )
}

function PolicyEditor({
  section,
  saved,
  close,
  onSaved,
}: {
  section: PolicySection
  saved: RuntimePolicySetting
  close: () => void
  onSaved: (value: RuntimePolicySetting) => void
}) {
  const [draft, setDraft] = useState(() => structuredClone(saved.policy))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [blocked, setBlocked] = useState(false)
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved.policy)
  const fieldPrefix = useId()
  const confirm = useAppConfirmation()
  const impact = useQuery({
    queryKey: ['billing-impact', saved.version],
    enabled: section.id === 'billing',
    queryFn: ({ signal }) => getBillingImpact(signal),
    retry: false,
    refetchOnWindowFocus: false,
    gcTime: 0,
  })
  const info = impact.data
  const enabling =
    section.id === 'billing' &&
    draft.creditBillingMode === 'enforced' &&
    saved.policy.creditBillingMode !== 'enforced'
  const waitForPreview =
    enabling &&
    (impact.isFetching || impact.isError || !info?.preview || info.version !== saved.version)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || blocked || !dirty || waitForPreview) return
    setBusy(true)
    setError('')
    try {
      if (
        enabling &&
        !(await confirm({
          title: billingMessages.confirm,
          description: billingMessages.consequence,
          confirmLabel: billingMessages.accept,
          cancelLabel: '取消',
          destructive: true,
        }))
      )
        return
      onSaved(
        await saveRuntimePolicy({
          version: saved.version,
          policy: draft,
          ...(enabling ? { preview: info?.preview } : {}),
        }),
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存失败')
      if (!(e instanceof APIError) || e.status !== 400) setBlocked(true)
    } finally {
      setBusy(false)
    }
  }
  const fields = section.fields.map((field) => {
    const id = `${fieldPrefix}-${field.name}`
    return (
      <div key={field.name} className="grid gap-1.5">
        <div className="flex items-center gap-2">
          <label htmlFor={id}>
            {field.label} <span className="text-soft">（{field.unit}）</span>
          </label>
          {field.notice && (
            <Tooltip content={field.notice}>
              <Button variant="ghost" size="icon" aria-label={`${field.label}说明`}>
                <Info className="size-3.5" />
              </Button>
            </Tooltip>
          )}
        </div>
        <Input
          id={id}
          type="number"
          min={field.name === 'agentDocumentsMB' ? draft.resource.agentDocumentMB : field.min}
          max={field.max}
          step={1}
          required
          disabled={busy || blocked}
          value={policyFieldValue(draft, field)}
          onChange={(event) => {
            const next = event.target.valueAsNumber
            if (Number.isFinite(next))
              setDraft((value) => ({
                ...value,
                [field.group]: { ...value[field.group], [field.name]: next },
              }))
          }}
        />
      </div>
    )
  })
  return (
    <EditorDialog title={section.label} dirty={dirty} busy={busy} close={close}>
      <form method="post" onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
        <EditorBody className="grid content-start gap-4">
          {section.id === 'billing' && (
            <FormSelect
              aria-label="生成计费模式"
              value={draft.creditBillingMode ?? 'shadow'}
              disabled={busy || blocked}
              onValueChange={(mode) => {
                if (mode === 'shadow' || mode === 'enforced')
                  setDraft((value) => ({ ...value, creditBillingMode: mode }))
              }}
            >
              <option value="shadow">{billingModeLabels.shadow}</option>
              <option value="enforced">{billingModeLabels.enforced}</option>
            </FormSelect>
          )}
          {section.id === 'billing' && (
            <section aria-label="正式扣费影响" className="grid min-w-0 gap-2 text-sm">
              <h3 className="font-medium">正式扣费影响</h3>
              <p>{billingMessages.consequence}</p>
              {impact.isFetching && <p role="status">正在模拟正式目录…</p>}
              {impact.isError && <FormError>{impact.error.message}</FormError>}
              {info && (
                <>
                  {info.version !== saved.version && <Alert>{billingMessages.stale}</Alert>}
                  <p>
                    个人零余额 {info.noBalance} 人 · 充值开关{info.recharge ? '已开' : '已关'} ·
                    在途 {formatCredits(info.held)} 积分 · 待核对 {info.unknown} 笔
                  </p>
                  {info.groups.map((g, i) => (
                    <div key={i} className="border-t border-line pt-2 wrap-anywhere">
                      <strong>{g.name}</strong> · 可选 {g.available} · 移除 {g.lost.length}
                      <p>
                        {g.first ? (
                          <>
                            首调样本 {g.sample} · {formatCredits(g.first)} 积分 · 余额或限额不足{' '}
                            {g.insufficient} 人
                            {g.budget && (
                              <>
                                <br />
                                默认推理预占 {formatCredits(g.budget)} 积分 · 计入个人上限后无法发送{' '}
                                {g.budgetShort} 人
                              </>
                            )}
                          </>
                        ) : (
                          '无可试算的对话样本'
                        )}
                      </p>
                      {g.lost.length > 0 && <p>{g.lost.join('、')}</p>}
                    </div>
                  ))}
                  {(
                    [
                      ['售价缺失或过期', info.unpriced],
                      ['成本待补', info.missingCost],
                      ['需用量或回执', info.metered],
                      ['计量能力不匹配', info.missingUsage],
                    ] as const
                  ).map(([label, list]) => (
                    <details key={label}>
                      <summary className="cursor-pointer">
                        {label} · {list.length}
                      </summary>
                      <p className="wrap-anywhere">{list.join('、') || '无'}</p>
                    </details>
                  ))}
                  <p className="text-muted-foreground">{billingMessages.scope}</p>
                </>
              )}
              <button
                type="button"
                disabled={busy || impact.isFetching}
                className="justify-self-start underline"
                onClick={() => void impact.refetch()}
              >
                刷新影响
              </button>
            </section>
          )}
          {fields}
          <FormError>{error}</FormError>
          {blocked && <Alert>请关闭编辑并重新载入，核对服务端版本后再修改。</Alert>}
        </EditorBody>
        <EditorFooter>
          <EditorCancel disabled={busy} />
          <PrimaryButton disabled={busy || blocked || !dirty || waitForPreview}>
            {busy ? '保存中…' : '保存'}
          </PrimaryButton>
        </EditorFooter>
      </form>
    </EditorDialog>
  )
}
