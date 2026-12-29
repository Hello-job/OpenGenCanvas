import { APIError } from '@opengencanvas/client/services/api/auth'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { formatCredits } from '@opengencanvas/client/lib/credits/amount'
import {
  createTestRecharge,
  confirmTestRecharge,
  getTestRechargeProduct,
} from '@opengencanvas/client/services/api/credits'

export function TestRecharge({ userId, scopeId }: { userId: string; scopeId: string }) {
  const confirm = useAppConfirmation()
  const cache = useQueryClient()
  const catalog = useQuery({
    queryKey: ['test-recharge-product', userId],
    queryFn: ({ signal }) => getTestRechargeProduct(signal),
    retry: false,
  })
  const product = catalog.data?.product
  const checkout = useMutation({
    mutationFn: async () => {
      if (!product) return
      if (
        !(await confirm({
          title: `向当前${scopeId.startsWith('team:') ? '团队' : '个人'}钱包充值 ${formatCredits(product.creditsMinor)} 积分？`,
          confirmLabel: `确认测试支付 ¥${(product.amountFen / 100).toFixed(2)}`,
        }))
      )
        return
      const key = `test-checkout:${userId}:${scopeId}`
      const requestId = sessionStorage.getItem(key) ?? crypto.randomUUID()
      sessionStorage.setItem(key, requestId)
      const order = await createTestRecharge(scopeId, requestId)
      const paid = order.status === 'pending' ? await confirmTestRecharge(scopeId, order.id) : order
      if (paid.status !== 'paid') throw new Error('充值订单尚未到账')
      sessionStorage.removeItem(key)
      await Promise.all([
        cache.invalidateQueries({ queryKey: ['credits', userId, scopeId] }),
        cache.invalidateQueries({ queryKey: ['credit-statements', userId, scopeId] }),
      ])
      return paid
    },
    retry: false,
  })
  if (catalog.error instanceof APIError && catalog.error.status === 404) return null
  if (!product) return <FormError>{catalog.error?.message}</FormError>
  return (
    <>
      <Button variant="secondary" disabled={checkout.isPending} onClick={() => checkout.mutate()}>
        测试充值
      </Button>
      {checkout.data && (
        <span role="status" className="text-sm tabular-nums">
          已到账 {formatCredits(checkout.data.creditsMinor)} 积分
        </span>
      )}
      <FormError>{checkout.error?.message}</FormError>
    </>
  )
}
