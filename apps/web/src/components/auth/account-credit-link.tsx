import { useQuery } from '@tanstack/react-query'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { ChevronRight, Wallet } from 'lucide-react'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { getCredits } from '@opengencanvas/client/services/api/credits'
import { formatCredits } from '@opengencanvas/client/lib/credits/amount'
import { billingModeLabels } from '@opengencanvas/client/lib/credits/execution'

export function AccountCreditLink({
  userId,
  scopeId,
  active,
  onSelect,
}: {
  userId: string
  scopeId: string
  active: boolean
  onSelect: (scopeId: string) => void
}) {
  const balance = useQuery({
    queryKey: ['credits', userId, scopeId, false],
    queryFn: ({ signal }) => getCredits(scopeId, false, signal),
    enabled: active,
    retry: false,
    refetchOnWindowFocus: false,
  })
  const team = scopeId.startsWith('team:')
  // A member's spending balance is separate from the team's public pool and other members.
  const account = balance.data?.accounts.find(
    (item) => item.scopeId === scopeId && item.memberId === (team ? userId : ''),
  )
  const value = balance.isError
    ? '—'
    : balance.isFetching
      ? '…'
      : account
        ? formatCredits(account.available)
        : '—'
  const mode = balance.data && billingModeLabels[balance.data.billingMode]
  return (
    <Tooltip
      content={
        balance.error?.message ??
        [mode, team ? '当前团队内我的可用额度' : '个人空间可用余额'].filter(Boolean).join(' · ')
      }
      side="right"
    >
      <Button
        variant="ghost"
        className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 text-sm text-soft outline-none hover:bg-accent hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
        onClick={() => onSelect(scopeId)}
      >
        <Wallet className="size-3.5 shrink-0" aria-hidden />
        <span className="flex-1 text-left">{team ? '我的团队积分' : '积分余额'}</span>
        <span
          className="max-w-28 truncate font-medium text-foreground tabular-nums"
          aria-live="polite"
        >
          {value}
        </span>
        <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      </Button>
    </Tooltip>
  )
}
