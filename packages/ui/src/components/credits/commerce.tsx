import { walletCopy } from '../../i18n/messages/billing'
import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { QRCodeSVG } from 'qrcode.react'
import {
  commerce,
  paymentLabels,
  yuan,
  type PaymentOrder,
} from '@opengencanvas/client/services/api/commerce'
import { formatCredits } from '@opengencanvas/client/lib/credits/amount'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'

const tracking = (status: PaymentOrder['status']) =>
  ['pending', 'received', 'refunding'].includes(status)
export function WalletCommerce({
  scope,
  user,
  target,
}: {
  scope: string
  user: string
  target: string
}) {
  const [open, setOpen] = useState(false)
  const [code, setCode] = useState('')
  const [offset, setOffset] = useState(0)
  const [qr, setQR] = useState<{ id: string; value: string } | null>(null)
  // Persist only the order id within this tab. Never persist or restore a payment code.
  const trackingKey = ['payment-status', user, scope].join(':')
  const [orderId, setOrderId] = useState(() => {
    try {
      return sessionStorage.getItem(trackingKey)
    } catch {
      return null
    }
  })
  function follow(id: string) {
    setOrderId(id)
    try {
      sessionStorage.setItem(trackingKey, id)
    } catch {
      /* In-memory tracking still works. */
    }
  }
  const [notice, setNotice] = useState('')
  const cache = useQueryClient()
  const confirm = useAppConfirmation()
  const shop = useQuery({
    queryKey: ['shop', user, scope],
    queryFn: () => commerce.shop(scope),
    staleTime: 30000,
    retry: false,
  })
  const orders = useQuery({
    queryKey: ['orders', user, scope, offset],
    queryFn: () => commerce.orders(offset, '', scope),
    enabled: open,
    retry: false,
  })
  const [clock, setClock] = useState(Date.now)
  useEffect(() => {
    if (!open) return
    setClock(Date.now())
    const id = setInterval(() => setClock(Date.now()), 1000)
    return () => clearInterval(id)
  }, [open])
  const now = shop.data?.serverTime
    ? Date.parse(shop.data.serverTime) + Math.max(0, clock - shop.dataUpdatedAt)
    : clock
  const payable = (o: PaymentOrder) => o.status === 'pending' && Date.parse(o.expiresAt) > now
  const tracked = useQuery({
    queryKey: ['payment-status', user, scope, orderId],
    queryFn: async () => {
      const order = (await commerce.orders(0, orderId!, scope)).find((o) => o.id === orderId)
      if (!order) throw new Error(walletCopy.missingOrder)
      return order
    },
    enabled: !!orderId,
    retry: false,
    gcTime: 0,
    refetchInterval: (query) =>
      query.state.data && tracking(query.state.data.status) ? 5000 : false,
  })
  const current = tracked.data
  useEffect(() => {
    if (!current?.status) return
    if (!tracking(current.status)) {
      try {
        if (sessionStorage.getItem(trackingKey) === current.id)
          sessionStorage.removeItem(trackingKey)
      } catch {
        /* Storage may be unavailable. */
      }
    }
    for (const key of ['orders', 'credits', 'credit-statements', 'shop', 'agent-budget'])
      void cache.invalidateQueries({
        queryKey: key === 'agent-budget' ? [key, user] : [key, user, scope],
      })
  }, [cache, current?.id, current?.status, trackingKey, scope, user])
  const refreshWallet = () =>
    Promise.all(
      ['credits', 'credit-statements'].map((key) =>
        cache.invalidateQueries({ queryKey: [key, user, scope] }),
      ),
    )
  const action = useMutation({
    mutationFn: (fn: () => Promise<void>) => fn(),
    retry: false,
    onMutate: () => setNotice(''),
    onSettled: async () => {
      await Promise.all([
        shop.refetch(),
        orders.refetch(),
        refreshWallet(),
        cache.invalidateQueries({ queryKey: ['payment-status', user, scope] }),
        cache.invalidateQueries({ queryKey: ['agent-budget', user] }),
      ])
    },
  })
  const busy = action.isPending
  async function checkout(o: PaymentOrder) {
    setQR(null)
    follow(o.id)
    const result = await commerce.checkout(scope, o.id)
    setQR({ id: o.id, value: result.qr })
  }
  const data = shop.data
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(v) => {
        if (busy) return
        setOpen(v)
        if (v) void shop.refetch()
        if (!v) {
          setQR(null)
          setCode('')
          setNotice('')
          action.reset()
          void refreshWallet()
        }
      }}
    >
      <Dialog.Trigger asChild>
        <Button variant="secondary">
          {data?.unavailable && data.checkinMinor === '0' ? '兑换码' : '充值与兑换'}
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[100] bg-black/50" />
        <Dialog.Content className={Dialog.centeredContentClassName} aria-describedby={undefined}>
          <header className="flex items-center justify-between border-b border-border px-5 py-3">
            <Dialog.Title>充值与兑换</Dialog.Title>
            <Dialog.Close asChild>
              <Button disabled={busy} variant="ghost">
                关闭
              </Button>
            </Dialog.Close>
          </header>
          <div className="space-y-4 overflow-y-auto p-5">
            <div className="font-medium wrap-anywhere">到账钱包 · {target}</div>
            {shop.isPending && <p role="status">正在获取充值方式…</p>}
            {data?.unavailable && !shop.isError && (
              <p className="text-sm text-muted-foreground">
                {walletCopy.reasons[data.unavailable]}
              </p>
            )}
            <FormError>
              {action.error?.message ||
                shop.error?.message ||
                orders.error?.message ||
                tracked.error?.message}
            </FormError>
            {notice && <div role="status">{notice}</div>}
            <div className="flex flex-wrap items-center gap-2">
              <Input
                className="min-w-40 flex-1"
                aria-label="兑换码"
                placeholder="兑换码"
                autoComplete="off"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                disabled={busy}
              />
              <Button
                disabled={busy || !code.trim()}
                onClick={() =>
                  action.mutate(async () => {
                    if (
                      !(await confirm({
                        title: '确认兑换到 ' + target + '？',
                        description: '兑换码只能使用一次，请核对到账钱包。',
                        confirmLabel: '确认兑换',
                        cancelLabel: '取消',
                      }))
                    )
                      return
                    const receipt = await commerce.redeem(scope, code.trim())
                    setCode('')
                    setNotice(
                      (receipt.replayed ? '已兑换过，未重复发放' : '兑换成功') +
                        ' · ' +
                        target +
                        ' · 到账 ' +
                        formatCredits(receipt.creditsMinor) +
                        ' 积分 · 可用 ' +
                        formatCredits(receipt.available),
                    )
                  })
                }
              >
                兑换
              </Button>
              {data && data.checkinMinor !== '0' && (
                <Button
                  variant="secondary"
                  disabled={busy || data.checkedIn || shop.isError}
                  onClick={() => action.mutate(() => commerce.checkin())}
                >
                  {data.checkedIn ? '已签到' : '签到 +' + formatCredits(data.checkinMinor)}
                </Button>
              )}
            </div>
            {data &&
              !shop.isError &&
              data.products.map((p) => (
                <div className="flex flex-wrap items-center gap-2" key={p.id}>
                  <div className="mr-auto">
                    {p.name} · {formatCredits(p.creditsMinor)} 积分 · {yuan(p.amountFen)}
                  </div>
                  {data.channels.map((channel) => (
                    <Button
                      key={channel}
                      disabled={busy}
                      onClick={() =>
                        action.mutate(async () => {
                          if (
                            !(await confirm({
                              title:
                                '向 ' +
                                target +
                                '钱包充值 ' +
                                formatCredits(p.creditsMinor) +
                                ' 积分？',
                              confirmLabel: paymentLabels[channel] + ' ' + yuan(p.amountFen),
                            }))
                          )
                            return
                          const key = ['payment', user, scope, data.version, p.id, channel].join(
                            ':',
                          )
                          const requestId = sessionStorage.getItem(key) ?? crypto.randomUUID()
                          sessionStorage.setItem(key, requestId)
                          const o = await commerce.create(scope, {
                            requestId,
                            productId: p.id,
                            channel,
                            version: data.version,
                          })
                          sessionStorage.removeItem(key)
                          setOffset(0)
                          if (o.status === 'pending') await checkout(o)
                          else if (tracking(o.status)) follow(o.id)
                        })
                      }
                    >
                      {paymentLabels[channel]}
                    </Button>
                  ))}
                </div>
              ))}
            {qr && tracked.isPending && <p role="status">正在查询订单…</p>}
            {current && (tracking(current.status) || qr?.id === current.id) && (
              <div role="status" className="grid justify-items-center gap-2">
                <span>
                  {paymentLabels[current.channel]} · {yuan(current.amountFen)} ·{' '}
                  {paymentLabels[current.status]}
                </span>
                <span>
                  {formatCredits(current.creditsMinor)} 积分 · {target}
                </span>
                {qr?.id === current.id && current.status === 'pending' && (
                  <span>
                    {payable(current)
                      ? '支付剩余 ' +
                        Math.ceil((Date.parse(current.expiresAt) - now) / 1000) +
                        ' 秒'
                      : '支付码已过期，请核对支付结果'}
                  </span>
                )}
                {qr?.id === current.id && payable(current) && !tracked.isError && (
                  <QRCodeSVG title="支付二维码" value={qr.value} size={208} marginSize={4} />
                )}
                {tracking(current.status) && (
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() => action.mutate(() => commerce.query(current.id, scope))}
                  >
                    核对支付结果
                  </Button>
                )}
              </div>
            )}
            <div className="flex items-center justify-between">
              <h3>充值订单</h3>
              <Button variant="ghost" disabled={busy} onClick={() => action.mutate(async () => {})}>
                刷新
              </Button>
            </div>
            {orders.data?.length === 0 && (
              <p className="text-sm text-muted-foreground">暂无充值订单</p>
            )}
            {orders.data?.map((o) => (
              <div
                key={o.id}
                className="flex flex-wrap items-center gap-2 border-t border-border pt-3"
              >
                <div className="mr-auto break-all">
                  {o.name} · {formatCredits(o.creditsMinor)} 积分 · {paymentLabels[o.channel]} ·{' '}
                  {yuan(o.amountFen)} · {paymentLabels[o.status]}
                  <div className="text-muted-foreground">
                    {new Date(o.createdAt).toLocaleString()} · {o.id}
                  </div>
                </div>
                {payable(o) && (
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() => action.mutate(() => checkout(o))}
                  >
                    支付码
                  </Button>
                )}
                {o.status === 'pending' && (
                  <Button
                    variant="ghost"
                    disabled={busy}
                    onClick={() =>
                      action.mutate(async () => {
                        if (await confirm('关闭这笔充值订单？')) {
                          await commerce.close(o.id, scope)
                          if (qr?.id === o.id) setQR(null)
                        }
                      })
                    }
                  >
                    关单
                  </Button>
                )}
                {tracking(o.status) && (
                  <Button
                    variant="ghost"
                    disabled={busy}
                    onClick={() => action.mutate(() => commerce.query(o.id, scope))}
                  >
                    查单
                  </Button>
                )}
              </div>
            ))}
            {(offset > 0 || orders.data?.length === 20) && (
              <div className="flex justify-end gap-2">
                <Button disabled={busy || !offset} onClick={() => setOffset(offset - 20)}>
                  上一页
                </Button>
                <Button
                  disabled={busy || orders.data?.length !== 20}
                  onClick={() => setOffset(offset + 20)}
                >
                  下一页
                </Button>
              </div>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
