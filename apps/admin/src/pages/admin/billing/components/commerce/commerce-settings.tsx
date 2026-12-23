import { useState } from 'react'
import { FormSelect } from '@/components/ui/form-select'
import { APIError } from '@openmera/client/services/api/auth'
import { commerce, type PaymentInput, type Settings } from '@openmera/client/services/api/commerce'
import { formatCredits, parseCredits } from '@openmera/client/lib/credits/amount'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import { Input } from '@openmera/ui/components/ui/input'
import { FormError } from '@openmera/ui/components/ui/form-error'
import {
  EditorDialog,
  EditorBody,
  EditorFooter,
  EditorCancel,
} from '@/pages/admin/components/editor-dialog'
import { AdminSection, AdminFieldGroup } from '@/pages/admin/components/form-fields'

const emptyKeys = { private: '', public: '', apiKey: '' }
const blank = { enabled: false, app: '', merchant: '', serial: '', platformId: '', sandbox: false }
function localTime(value?: string) {
  if (!value) return ''
  const t = new Date(value)
  return new Date(t.getTime() - t.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}
const draft = (initial: Settings) => ({
  enabled: initial.policy.enabled,
  signup: formatCredits(initial.policy.signupMinor),
  checkin: formatCredits(initial.policy.checkinMinor),
  products: initial.policy.products.map((p) => ({ ...p, credits: formatCredits(p.creditsMinor) })),
  gateway: initial.policy.gateway,
  secrets: { wechat: emptyKeys, alipay: emptyKeys },
})
export function PaymentSettings({
  initial,
  close,
  saved,
}: {
  initial: Settings
  close: () => void
  saved: () => void
}) {
  const [v, set] = useState(() => draft(initial))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  async function submit() {
    if (busy || conflict) return
    setBusy(true)
    setError('')
    try {
      const input: PaymentInput = {
        version: initial.version,
        clear: false,
        secrets: v.secrets,
        policy: {
          enabled: v.enabled,
          gateway: v.gateway,
          signupMinor: parseCredits(v.signup),
          checkinMinor: parseCredits(v.checkin),
          products: v.products.map(({ credits, ...p }) => ({
            ...p,
            name: p.name.trim(),
            creditsMinor: parseCredits(credits),
          })),
        },
      }
      await commerce.save(input)
      saved()
    } catch (e) {
      setConflict(e instanceof APIError && e.status === 409)
      setError(e instanceof Error ? e.message : '保存失败')
    } finally {
      setBusy(false)
    }
  }
  return (
    <EditorDialog
      title="充值与赠送设置"
      close={close}
      busy={busy}
      dirty={JSON.stringify(v) !== JSON.stringify(draft(initial))}
    >
      <EditorBody>
        <fieldset disabled={busy || conflict} className="grid min-w-0 gap-6 text-sm">
          <label className="flex min-h-8 items-center gap-2">
            <input
              type="checkbox"
              checked={v.enabled}
              onChange={(e) => set({ ...v, enabled: e.target.checked })}
            />
            开放充值
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label>
              注册赠送积分
              <Input value={v.signup} onChange={(e) => set({ ...v, signup: e.target.value })} />
            </label>
            <label>
              每日签到积分
              <Input value={v.checkin} onChange={(e) => set({ ...v, checkin: e.target.value })} />
            </label>
          </div>
          <AdminSection
            title="充值商品"
            action={
              <Button
                size="sm"
                onClick={() =>
                  set({
                    ...v,
                    products: [
                      ...v.products,
                      {
                        id: crypto.randomUUID(),
                        name: '',
                        credits: '1',
                        creditsMinor: '0',
                        amountFen: 100,
                        enabled: true,
                      },
                    ],
                  })
                }
              >
                添加商品
              </Button>
            }
          >
            {v.products.map((p) => {
              const update = (patch: Partial<typeof p>) =>
                set({
                  ...v,
                  products: v.products.map((x) => (x.id === p.id ? { ...x, ...patch } : x)),
                })
              return (
                <div
                  key={p.id}
                  className="grid min-w-0 items-end gap-2 border-t border-admin-line pt-3 sm:grid-cols-[2fr_1fr_1fr_auto_auto]"
                >
                  <label>
                    商品名
                    <Input
                      maxLength={64}
                      value={p.name}
                      onChange={(e) => update({ name: e.target.value })}
                    />
                  </label>
                  <label>
                    售价（分）
                    <Input
                      type="number"
                      min={1}
                      step={1}
                      value={p.amountFen || ''}
                      onChange={(e) => update({ amountFen: Number(e.target.value) })}
                    />
                  </label>
                  <label>
                    到账积分
                    <Input
                      value={p.credits}
                      onChange={(e) => update({ credits: e.target.value })}
                    />
                  </label>
                  <label className="flex min-h-9 items-center gap-2">
                    <input
                      type="checkbox"
                      checked={p.enabled}
                      onChange={(e) => update({ enabled: e.target.checked })}
                    />
                    上架
                  </label>
                  <Button
                    variant="ghost"
                    onClick={() => set({ ...v, products: v.products.filter((x) => x.id !== p.id) })}
                  >
                    移除
                  </Button>
                  <AdminFieldGroup title="销售时段与限购" className="col-span-full">
                    <div className="grid gap-2 sm:grid-cols-2">
                      {(['startsAt', 'endsAt'] as const).map((k) => (
                        <label key={k}>
                          {k === 'startsAt' ? '开售时间' : '结束时间'}
                          <Input
                            type="datetime-local"
                            value={localTime(p[k])}
                            onChange={(e) =>
                              update({
                                [k]: e.target.value
                                  ? new Date(e.target.value).toISOString()
                                  : undefined,
                              })
                            }
                          />
                        </label>
                      ))}
                      {(['stock', 'perUser'] as const).map((k) => (
                        <label key={k}>
                          {k === 'stock' ? '总库存' : '每人限购'}
                          <Input
                            type="number"
                            placeholder="不限"
                            min={0}
                            max={1000000000}
                            value={p[k] || ''}
                            onChange={(e) => update({ [k]: Number(e.target.value) })}
                          />
                        </label>
                      ))}
                      <FormSelect
                        aria-label="限购周期"
                        disabled={busy || conflict}
                        value={p.period ?? 'all'}
                        onValueChange={(value) => update({ period: value as typeof p.period })}
                      >
                        <option value="all">累计限购</option>
                        <option value="day">每日限购</option>
                        <option value="week">每周限购</option>
                        <option value="month">每月限购</option>
                      </FormSelect>
                    </div>
                  </AdminFieldGroup>
                </div>
              )
            })}
          </AdminSection>
          {(['wechat', 'alipay'] as const).map((k) => {
            const m = v.gateway[k],
              keys = v.secrets[k]
            const change = (patch: Partial<typeof m>) =>
              set({ ...v, gateway: { ...v.gateway, [k]: { ...m, ...patch } } })
            const key = (name: keyof typeof keys, value: string) =>
              set({ ...v, secrets: { ...v.secrets, [k]: { ...keys, [name]: value } } })
            return (
              <AdminSection
                key={k}
                title={k === 'wechat' ? '微信 Native' : '支付宝当面付'}
                action={
                  <label className="flex min-h-8 items-center gap-2">
                    <input
                      type="checkbox"
                      checked={m.enabled}
                      onChange={(e) => change({ enabled: e.target.checked })}
                    />
                    启用
                  </label>
                }
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <label>
                    应用 ID
                    <Input value={m.app} onChange={(e) => change({ app: e.target.value.trim() })} />
                  </label>
                  <label>
                    {k === 'wechat' ? '商户号' : '收款方 PID'}
                    <Input
                      value={m.merchant}
                      onChange={(e) => change({ merchant: e.target.value.trim() })}
                    />
                  </label>
                  {k === 'wechat' ? (
                    <>
                      <label>
                        商户证书序列号
                        <Input
                          value={m.serial}
                          onChange={(e) => change({ serial: e.target.value.trim() })}
                        />
                      </label>
                      <label>
                        微信支付公钥 ID
                        <Input
                          value={m.platformId}
                          onChange={(e) => change({ platformId: e.target.value.trim() })}
                        />
                      </label>
                    </>
                  ) : (
                    <label className="flex min-h-8 items-center gap-2">
                      <input
                        type="checkbox"
                        checked={m.sandbox}
                        onChange={(e) => change({ sandbox: e.target.checked })}
                      />
                      支付宝沙箱
                    </label>
                  )}
                </div>
                <AdminFieldGroup
                  className="mt-3"
                  title={
                    initial.policy.gateway[k].merchant ? '商户密钥（已配置，整组替换）' : '商户密钥'
                  }
                >
                  <div className="grid gap-3">
                    <label>
                      商户私钥
                      <textarea
                        className="[\-webkit-text-security:disc] block min-h-20 w-full rounded-md border border-border bg-field p-2"
                        autoComplete="off"
                        spellCheck={false}
                        value={keys.private}
                        onChange={(e) => key('private', e.target.value)}
                      />
                    </label>
                    <label>
                      支付平台公钥
                      <textarea
                        className="block min-h-20 w-full rounded-md border border-border bg-field p-2"
                        autoComplete="off"
                        spellCheck={false}
                        value={keys.public}
                        onChange={(e) => key('public', e.target.value)}
                      />
                    </label>
                    {k === 'wechat' && (
                      <label>
                        API v3 密钥
                        <Input
                          type="password"
                          autoComplete="new-password"
                          value={keys.apiKey}
                          onChange={(e) => key('apiKey', e.target.value)}
                        />
                      </label>
                    )}
                    <Button
                      variant="ghost"
                      onClick={() =>
                        set({
                          ...v,
                          gateway: { ...v.gateway, [k]: blank },
                          secrets: { ...v.secrets, [k]: emptyKeys },
                        })
                      }
                    >
                      清除当前渠道配置
                    </Button>
                  </div>
                </AdminFieldGroup>
              </AdminSection>
            )
          })}
        </fieldset>
      </EditorBody>
      <EditorFooter>
        <FormError>{error}</FormError>
        <EditorCancel disabled={busy} />
        <Button disabled={busy || conflict} onClick={() => void submit()}>
          保存
        </Button>
      </EditorFooter>
    </EditorDialog>
  )
}
