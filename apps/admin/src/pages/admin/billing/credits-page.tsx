import { AdminOverview } from '../components/overview'
import { SegmentedFilter } from '../components/segmented-filter'
import { workspaceMessages as w } from '@/i18n/messages/workspace'
import { CommerceAdmin } from './components/commerce/commerce'
import { SalesGroups } from './components/sales/sales-groups'
import { Finance } from './components/accounting/finance'
import { OrderLookup } from './components/accounting/accounting'
import { CreditExecutions } from '@opengencanvas/ui/components/credits/executions'
import { useCreditPrices, usePricingPolicy } from '@/pages/admin/pricing/hooks/use-credit-prices'
import { GlobalPricingDialog } from '@/pages/admin/pricing/components/credit-prices/global-pricing-dialog'
import { AdminCreditAccount } from './components/accounting/credit-account'
import {
  AdminRefresh,
  AdminSearch,
  AdminTablePanel,
  AdminToolbar,
} from '@/pages/admin/components/list-layout'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRowHeader,
} from '@/components/ui/table'
import { ArrowUpRight, Wallet, Users, UserRound } from 'lucide-react'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'

import { AdminHeading } from '@/pages/admin/components/page-heading'
import { AdminError } from '@/pages/admin/components/request-error'
import { Pagination } from '@/pages/admin/components/pagination'
import { listCreditScopes } from '@opengencanvas/client/services/api/credits'
import { formatCredits } from '@opengencanvas/client/lib/credits/amount'
export type CreditView = 'accounts' | 'review' | 'finance' | 'sales' | 'commerce'
export function CreditsAdmin({
  userId,
  view,
  setView,
}: {
  userId: string
  view: CreditView
  setView: (next: CreditView) => void
}) {
  const [adjusting, setAdjusting] = useState(false)
  const [settings, setSettings] = useState(false)
  const policy = usePricingPolicy()
  const prices = useCreditPrices(userId)
  const [search, setSearch] = useState('')
  const [draft, setDraft] = useState('')
  const [page, setPage] = useState(0)
  const [selected, setSelected] = useState<{ id: string; name: string } | null>(null)
  const scopes = useQuery({
    queryKey: ['admin-credit-scopes', userId, search, page],
    queryFn: ({ signal }) => listCreditScopes(search, page * 20, signal),
    retry: false,
  })
  if (selected && view === 'accounts')
    return (
      <AdminCreditAccount
        userId={userId}
        scopeId={selected.id}
        name={selected.name}
        initialAdjustment={adjusting}
        onBack={() => {
          setSelected(null)
          setAdjusting(false)
          void scopes.refetch()
        }}
      />
    )
  return (
    <>
      <AdminHeading title="积分运营">
        <AdminRefresh disabled={scopes.isFetching} onClick={() => void scopes.refetch()} />
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            setView('accounts')
            setAdjusting(true)
          }}
        >
          人工调账
        </Button>
        <Button
          size="sm"
          disabled={!policy.data || !prices.data || policy.isError || prices.isError}
          onClick={() => setSettings(true)}
        >
          积分策略
        </Button>
      </AdminHeading>
      {settings && prices.data && policy.data && (
        <GlobalPricingDialog
          initial={policy.data}
          models={prices.data.items}
          close={() => setSettings(false)}
          saved={async () => {
            setSettings(false)
            await Promise.all([policy.refetch(), prices.refetch()])
          }}
        />
      )}
      <SegmentedFilter<CreditView>
        label={w.creditsView}
        value={view}
        options={[
          { value: 'accounts', label: w.accounts },
          { value: 'review', label: w.review },
          { value: 'sales', label: w.sales },
          { value: 'commerce', label: w.commerce },
          { value: 'finance', label: w.finance },
        ]}
        onChange={(next) => {
          if (next !== 'accounts') setAdjusting(false)
          setView(next)
        }}
      />
      {view === 'commerce' ? (
        <CommerceAdmin userId={userId} />
      ) : view === 'sales' ? (
        <SalesGroups userId={userId} prices={prices.isError ? undefined : prices.data?.items} />
      ) : view === 'finance' ? (
        <Finance userId={userId} />
      ) : view === 'review' ? (
        <AuditableOrders userId={userId} />
      ) : (
        <>
          <AdminOverview
            items={[
              {
                label: search ? w.matchedAccounts : w.pageAccounts,
                value: scopes.data?.total,
                icon: Wallet,
              },
              {
                label: w.personal,
                value: scopes.data?.items.filter((item) => item.kind !== 'team').length,
                icon: UserRound,
              },
              {
                label: w.teams,
                value: scopes.data?.items.filter((item) => item.kind === 'team').length,
                icon: Users,
              },
            ]}
          />
          {adjusting && (
            <div className="bg-admin-tint text-admin-emphasis mb-3 flex items-center justify-between rounded-menu px-4 py-2">
              <h2>选择调账账户</h2>
              <Button size="sm" variant="ghost" onClick={() => setAdjusting(false)}>
                取消
              </Button>
            </div>
          )}
          <AdminToolbar>
            <form
              className="flex w-full flex-wrap items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                setSearch(draft)
                setPage(0)
              }}
            >
              <AdminSearch
                aria-label="搜索账户"
                placeholder="邮箱或团队名称"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                maxLength={100}
              />
              <Button type="submit" variant="outline" size="sm" className="h-9">
                搜索
              </Button>
            </form>
          </AdminToolbar>
          <AdminError error={scopes.error?.message ?? ''} retry={() => void scopes.refetch()} />
          <AdminTablePanel
            label="积分账户"
            loading={scopes.isPending}
            empty={!scopes.data?.items.length && !scopes.isError}
            icon={Wallet}
            footer={<Pagination page={page} total={scopes.data?.total ?? 0} onChange={setPage} />}
          >
            <Table className="admin-stacked-table admin-account-table">
              <TableHeader className="max-md:sr-only">
                <tr>
                  <TableHead>空间</TableHead>

                  <TableHead>{w.availableCredits}</TableHead>
                  <TableHead>{w.reservedCredits}</TableHead>
                  <TableHead className="w-20 text-right">操作</TableHead>
                </tr>
              </TableHeader>
              <TableBody>
                {scopes.data?.items.map((item) => (
                  <tr key={item.scopeId}>
                    <TableRowHeader>
                      <span className="block max-w-[min(16rem,40vw)] truncate" title={item.name}>
                        {item.name}
                      </span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        {item.kind === 'team' ? '团队' : '个人'}
                      </span>
                    </TableRowHeader>

                    <TableCell className="tabular-nums">
                      <span className="mr-2 text-xs text-muted-foreground md:hidden">
                        {w.availableCredits}
                      </span>
                      {formatCredits(item.available)}
                    </TableCell>
                    <TableCell className="tabular-nums">
                      <span className="mr-2 text-xs text-muted-foreground md:hidden">
                        {w.reservedCredits}
                      </span>
                      {formatCredits(item.reserved)}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`查看 ${item.name}`}
                        disabled={scopes.isError || scopes.isFetching}
                        onClick={() => setSelected({ id: item.scopeId, name: item.name })}
                      >
                        <ArrowUpRight className="size-3.5" aria-hidden />
                      </Button>
                    </TableCell>
                  </tr>
                ))}
              </TableBody>
            </Table>
          </AdminTablePanel>
        </>
      )}
    </>
  )
}

function AuditableOrders({ userId }: { userId: string }) {
  const [id, setId] = useState('')
  return (
    <>
      <div className="admin-credit-review min-w-0">
        <CreditExecutions userId={userId} scopeId="" admin active onAudit={setId} />
      </div>
      {id && <OrderLookup initial={id} close={() => setId('')} />}
    </>
  )
}
