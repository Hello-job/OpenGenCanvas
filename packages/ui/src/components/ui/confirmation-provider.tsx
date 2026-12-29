import { useEffect, type ReactNode } from 'react'
import { registerCreditConfirmation } from '@opengencanvas/client/services/api/auth'
import { formatCredits } from '@opengencanvas/client/lib/credits/amount'
import { ConfirmationDialog } from '@opengencanvas/ui/components/ui/confirmation-dialog'
import { ConfirmationContext } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { useConfirmation } from '@opengencanvas/ui/hooks/use-confirmation'

export function ConfirmationProvider({ children }: { children: ReactNode }) {
  const confirmation = useConfirmation()
  const confirm = confirmation.confirm
  useEffect(
    () =>
      registerCreditConfirmation((quote, signal) =>
        confirm(
          {
            title: quote.reserveOnly ? '确认积分上限' : '确认积分',
            description: `${quote.scopeId?.startsWith('personal:') ? '个人空间 · ' : quote.scopeId ? '团队钱包 ' + (quote.scopeName ?? quote.scopeId.slice(5)) + ' · ' : ''}${quote.count > 1 ? quote.count + ' 项合计，' : ''}${quote.reserveOnly ? '最多预留' : '共需'} ${formatCredits(quote.amount)} 积分${quote.runLimit ? `，整轮上限 ${formatCredits(quote.runLimit)} 积分` : ''}${quote.remaining !== undefined ? `，确认后剩余 ${formatCredits(quote.remaining)} 积分` : quote.runLimit ? '，媒体生成另行确认' : ''}`,
            confirmLabel: '确认提交',
          },
          signal,
        ),
      ),
    [confirm],
  )
  return (
    <ConfirmationContext.Provider value={confirmation.confirm}>
      {children}
      <ConfirmationDialog {...confirmation.dialog} />
    </ConfirmationContext.Provider>
  )
}
