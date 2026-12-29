import { WalletEntries } from './user-orders'
import { walletCopy } from '../../i18n/messages/billing'
import { WalletCommerce } from './commerce'
import { TestRecharge } from './test-recharge'
import { CreditTableSurface } from './table-surface'
import { cn } from '@opengencanvas/ui/lib/utils'
import { usePanelNavigationGuard } from '@opengencanvas/ui/hooks/use-panel-navigation-guard'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useBlocker } from '@tanstack/react-router'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@opengencanvas/ui/components/ui/beui/select'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@opengencanvas/ui/components/ui/beui/tabs'
import { CreditExecutions } from '@opengencanvas/ui/components/credits/executions'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { X } from 'lucide-react'
import { getCredits, listCreditStatements } from '@opengencanvas/client/services/api/credits'
import { getTeam } from '@opengencanvas/client/services/api/teams'
import { useCreditTransfer } from '@opengencanvas/client/hooks/use-credit-transfer'
import { formatCredits, parseCredits, creditKinds } from '@opengencanvas/client/lib/credits/amount'
import { billingModeLabels } from '@opengencanvas/client/lib/credits/execution'

export function CreditLedger({
  userId,
  scopeId,
  admin = false,
  grantRecipient,
  initialAdjustment = false,
}: {
  userId: string
  scopeId: string
  admin?: boolean
  grantRecipient?: string
  initialAdjustment?: boolean
}) {
  const confirmAction = useAppConfirmation()

  const [view, setView] = useState('wallet')
  const [offset, setOffset] = useState(0)
  const [open, setOpen] = useState(false)
  const [units, setUnits] = useState('')
  const [reason, setReason] = useState('')
  const [member, setMember] = useState('')
  const [direction, setDirection] = useState('add')
  const [validation, setValidation] = useState('')
  const [loadedVersion, setLoadedVersion] = useState(0)
  const transfer = useCreditTransfer(userId, scopeId, admin)
  const balance = useQuery({
    queryKey: ['credits', userId, scopeId, admin],
    queryFn: ({ signal }) => getCredits(scopeId, admin, signal),
    retry: false,
    refetchOnWindowFocus: false,
  })
  const entries = useQuery({
    queryKey: ['credit-statements', userId, scopeId, admin, offset],
    queryFn: ({ signal }) => listCreditStatements(scopeId, offset, admin, signal),
    retry: false,
    refetchOnWindowFocus: false,
  })
  const teamId = scopeId.startsWith('team:') ? scopeId.slice(5) : ''
  const team = useQuery({
    queryKey: ['teams', userId, teamId],
    queryFn: ({ signal }) => getTeam(teamId, signal),
    enabled: !!teamId && !admin,
    retry: false,
    refetchOnWindowFocus: false,
  })
  const members = team.data?.members.filter((m) => m.role !== 'viewer' && !m.disabled) ?? []
  const memberOptions =
    direction === 'add'
      ? members.map((m) => ({ id: m.userId, name: m.email }))
      : (balance.data?.accounts
          .filter((a) => a.memberId && a.available !== '0')
          .map((a) => ({ id: a.memberId, name: a.email || a.memberId })) ?? [])

  const dirty = !!units || !!reason
  const shouldBlock = async () =>
    transfer.busy ||
    (!!transfer.pending &&
      !(await confirmAction('请求结果待核对，离开后可恢复原请求。继续离开？'))) ||
    (open && dirty && !(await confirmAction('放弃未保存的调整？')))
  useBlocker({
    shouldBlockFn: shouldBlock,
    enableBeforeUnload: transfer.busy || !!transfer.pending || (open && dirty),
  })
  usePanelNavigationGuard(async () => !(await shouldBlock()), false, false)
  const blocked =
    !transfer.ready ||
    transfer.busy ||
    transfer.conflict ||
    balance.isError ||
    balance.isFetching ||
    !balance.data ||
    (!admin && (team.isError || team.isFetching || !team.data))
  const grantEntry = admin && !!grantRecipient
  const openedGrant = useRef(false)
  useEffect(() => {
    if (
      !(grantEntry || (admin && initialAdjustment)) ||
      openedGrant.current ||
      blocked ||
      !balance.data?.canManage
    )
      return
    openedGrant.current = true
    if (transfer.pending) return
    setLoadedVersion(balance.data.version)
    setOpen(true)
  }, [admin, initialAdjustment, grantEntry, blocked, balance.data, transfer.pending])

  async function refresh() {
    const result = await balance.refetch()
    await entries.refetch()
    if (!result.error) {
      transfer.clearConflict()
      setOpen(false)
      setUnits('')
      setReason('')
      setValidation('')
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (blocked || transfer.pending) return
    try {
      const minor = parseCredits(units)
      if (minor === '0') throw new Error('积分必须大于零')
      const success = await transfer.run({
        requestId: crypto.randomUUID(),
        version: loadedVersion,
        amount: `${direction === 'subtract' ? '-' : ''}${minor}`,
        reason: reason.trim(),
        ...(admin ? {} : { memberId: member }),
      })
      if (success) {
        setOpen(false)
        setUnits('')
        setReason('')
        setOffset(0)
        await refresh()
      }
    } catch (cause) {
      setValidation(cause instanceof Error ? cause.message : '请检查积分')
    }
  }
  const close = async () => {
    if (
      !transfer.busy &&
      !transfer.pending &&
      (!dirty || (await confirmAction('放弃未保存的调整？')))
    ) {
      setOpen(false)
      setUnits('')
      setReason('')
      setValidation('')
    }
  }
  return (
    <>
      {(!admin || view === 'wallet') && (
        <div className="mb-5 flex flex-wrap items-center justify-end gap-3 [&_button]:whitespace-nowrap">
          {!admin && (
            <span className="mr-auto text-sm text-muted-foreground max-sm:basis-full">
              {balance.data &&
                (balance.data.billingMode === 'shadow'
                  ? '只试算，不扣积分'
                  : billingModeLabels[balance.data.billingMode])}
              {balance.data?.salesName && (
                <>
                  {' '}
                  · {balance.data.salesName} · 基础组倍率{' '}
                  {(balance.data.salesMultiplier ?? 10000) / 10000}×
                </>
              )}
              {!teamId && (
                <a
                  className="ml-3 inline-block underline underline-offset-4"
                  href="/account#budget"
                >
                  {walletCopy.budgetLink}
                </a>
              )}
            </span>
          )}
          {!admin && view === 'wallet' && balance.data?.canManage && (
            <>
              <WalletCommerce
                target={teamId ? (team.data?.team.name || scopeId) + ' · 公共池' : '个人空间'}
                key={userId + scopeId}
                scope={scopeId}
                user={userId}
              />
              <TestRecharge key={scopeId} scopeId={scopeId} userId={userId} />
            </>
          )}
          {view === 'wallet' &&
            (admin || (!!teamId && balance.data?.canManage)) &&
            !transfer.pending && (
              <Button
                variant="secondary"
                disabled={blocked || !balance.data?.canManage}
                onClick={() => {
                  setLoadedVersion(balance.data!.version)
                  setMember(members[0]?.userId ?? '')
                  setDirection('add')
                  setValidation('')
                  setOpen(true)
                }}
              >
                {grantEntry ? '加积分' : admin ? '调整积分' : '分配额度'}
              </Button>
            )}
          {view === 'wallet' && (
            <Button
              variant="ghost"
              disabled={transfer.busy || balance.isFetching}
              onClick={() => void refresh()}
            >
              重新载入
            </Button>
          )}
        </div>
      )}
      <FormError>
        {validation ||
          transfer.error ||
          balance.error?.message ||
          entries.error?.message ||
          team.error?.message}
      </FormError>
      {transfer.journal.legacyId && (
        <div className="my-4 flex flex-wrap items-center gap-3">
          <span role="alert">旧版积分请求待核对 · {transfer.journal.legacyId}</span>
          <Button
            onClick={async () => {
              if (transfer.journal.acknowledge()) await refresh()
            }}
          >
            已核对流水，清除旧记录
          </Button>
        </div>
      )}
      {transfer.pending && (
        <div className="my-4 flex items-center gap-3">
          <span role="status">
            {formatCredits(transfer.pending.amount)} · {transfer.pending.reason}
          </span>
          <Button
            disabled={transfer.busy || !transfer.ready}
            onClick={async () => {
              if (await transfer.run()) await refresh()
            }}
          >
            重试原请求
          </Button>
        </div>
      )}
      <Tabs value={view} onValueChange={setView} variant="underline">
        <TabsList aria-label="积分记录">
          <TabsTrigger value="wallet">额度流水</TabsTrigger>
          <TabsTrigger value="executions">生成计费</TabsTrigger>
        </TabsList>
        <TabsContent value="wallet">
          {balance.isPending && <p role="status">正在载入…</p>}
          {balance.data && (
            <CreditTableSurface admin={admin} label="积分余额">
              <table className="w-full text-left text-sm whitespace-nowrap">
                <thead>
                  <tr className="border-b border-line text-muted-foreground">
                    <th className="py-3 font-normal">账户</th>
                    <th className="px-4 py-3 font-normal">可用积分</th>
                    <th className="py-3 font-normal">在途积分</th>
                  </tr>
                </thead>
                <tbody>
                  {balance.data.accounts.map((a) => (
                    <tr key={a.id} className="border-b border-line">
                      <td className="py-3">
                        {a.memberId ? a.email || a.memberId : teamId ? '公共池' : '个人空间'}
                      </td>
                      <td className="px-4 py-3 tabular-nums">{formatCredits(a.available)}</td>
                      <td className="py-3 tabular-nums">{formatCredits(a.reserved)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CreditTableSurface>
          )}
          {!admin && balance.data?.salesName && (
            <p className="mt-2 text-xs text-muted-foreground">{walletCopy.limited}</p>
          )}
          {!admin ? (
            entries.data && (
              <WalletEntries
                items={entries.data.items}
                name={(id) =>
                  balance.data?.accounts.find((a) => a.id === id)?.email ||
                  (id.endsWith('|') ? (teamId ? '公共池' : '个人空间') : id.split('|')[1] || id)
                }
              />
            )
          ) : (
            <CreditTableSurface admin={admin} label="额度流水" className={admin ? 'mt-5' : 'mt-8'}>
              <table className="w-full text-left text-sm whitespace-nowrap">
                <thead>
                  <tr className="border-b border-line text-muted-foreground">
                    <th className="py-3 font-normal">流水</th>
                    <th className="px-4 py-3 font-normal">账户</th>
                    <th className="px-4 py-3 font-normal">可用变动</th>
                    <th className="px-4 py-3 font-normal">在途变动</th>
                    <th className="py-3 font-normal">原因</th>
                    <th className="px-4 py-3 font-normal">时间</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.data?.items.flatMap((op) =>
                    (op.entries.length
                      ? op.entries
                      : [{ id: op.id, accountId: '', availableDelta: '0', reservedDelta: '0' }]
                    ).map((entry) => (
                      <tr key={entry.id} className="border-b border-line">
                        <td className="py-3">{creditKinds[op.kind]}</td>
                        <td className="px-4 py-3">
                          {entry.accountId
                            ? balance.data?.accounts.find((a) => a.id === entry.accountId)?.email ||
                              (entry.accountId.endsWith('|')
                                ? teamId
                                  ? '公共池'
                                  : '个人空间'
                                : entry.accountId.split('|')[1])
                            : '—'}
                        </td>
                        <td className="px-4 py-3 tabular-nums">
                          {formatCredits(entry.availableDelta)}
                        </td>
                        <td className="px-4 py-3 tabular-nums">
                          {formatCredits(entry.reservedDelta)}
                        </td>
                        <td className="py-3">{op.reason}</td>
                        <td className="px-4 py-3 text-muted-foreground">
                          {new Date(op.createdAt).toLocaleString()}
                        </td>
                      </tr>
                    )),
                  )}
                </tbody>
              </table>
            </CreditTableSurface>
          )}
          {(offset > 0 || (entries.data?.items.length ?? 0) >= 50) && (
            <div
              className={cn(
                'mt-4 flex justify-end gap-3',
                admin && 'mt-2 min-h-10 items-center gap-2 px-1',
              )}
            >
              <Button
                variant={admin ? 'outline' : 'ghost'}
                size={admin ? 'sm' : undefined}
                disabled={offset === 0 || entries.isFetching}
                onClick={() => setOffset(Math.max(0, offset - 50))}
              >
                上一页
              </Button>
              <Button
                variant={admin ? 'outline' : 'ghost'}
                size={admin ? 'sm' : undefined}
                disabled={entries.isFetching || (entries.data?.items.length ?? 0) < 50}
                onClick={() => setOffset(offset + 50)}
              >
                下一页
              </Button>
            </div>
          )}
        </TabsContent>
        <TabsContent value="executions">
          <CreditExecutions
            userId={userId}
            scopeId={scopeId}
            admin={admin}
            active={view === 'executions'}
          />
        </TabsContent>
      </Tabs>
      <Dialog.Root
        open={open}
        onOpenChange={(next) => {
          if (!next) close()
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[100] bg-black/60" />
          <Dialog.Content
            aria-describedby={undefined}
            onEscapeKeyDown={(e) => {
              if (transfer.busy || transfer.pending) e.preventDefault()
            }}
            onInteractOutside={(e) => {
              if (transfer.busy || transfer.pending) e.preventDefault()
            }}
            className={
              admin
                ? cn(Dialog.centeredContentClassName, 'overflow-y-auto p-4 sm:p-6')
                : 'fixed inset-y-0 right-0 z-[101] w-[min(480px,100vw)] overflow-y-auto border-l border-line bg-surface p-6 text-sm'
            }
          >
            <div
              className={cn(
                'mb-6 flex items-center justify-between',
                admin &&
                  '-mx-4 -mt-4 mb-4 min-h-14 border-b border-admin-line px-4 sm:-mx-6 sm:-mt-6 sm:px-6',
              )}
            >
              <Dialog.Title className={admin ? 'font-semibold' : undefined}>
                {grantEntry ? `给 ${grantRecipient} 加积分` : admin ? '调整积分' : '分配额度'}
              </Dialog.Title>
              <IconButton
                aria-label="关闭"
                disabled={transfer.busy || !!transfer.pending}
                onClick={close}
              >
                <X />
              </IconButton>
            </div>
            <form
              className={cn('grid gap-5', admin && 'gap-4 [&>button]:justify-self-end')}
              method={admin ? 'post' : undefined}
              onSubmit={(event) => void submit(event)}
            >
              <FormError>{validation || transfer.error}</FormError>
              <fieldset disabled={blocked || !!transfer.pending} className="grid gap-5">
                {!admin && (
                  <label className="grid gap-2">
                    成员
                    <Select value={member} onValueChange={setMember}>
                      <SelectTrigger aria-label="额度成员">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {memberOptions.map((m) => (
                          <SelectItem key={m.id} value={m.id}>
                            {m.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </label>
                )}
                {!grantEntry && (
                  <label className="grid gap-2">
                    操作
                    <Select value={direction} onValueChange={setDirection}>
                      <SelectTrigger aria-label="积分操作">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="add">{admin ? '增加' : '分配'}</SelectItem>
                        <SelectItem value="subtract">{admin ? '扣回' : '收回'}</SelectItem>
                      </SelectContent>
                    </Select>
                  </label>
                )}
                <label className="grid gap-2">
                  积分
                  <Input
                    inputMode="decimal"
                    value={units}
                    onChange={(e) => setUnits(e.target.value)}
                    required
                  />
                </label>
                <label className="grid gap-2">
                  原因
                  <Input
                    value={reason}
                    maxLength={200}
                    onChange={(e) => setReason(e.target.value)}
                    required
                  />
                </label>
              </fieldset>
              {transfer.conflict && (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={transfer.busy}
                  onClick={() => void refresh()}
                >
                  重新载入
                </Button>
              )}
              {transfer.pending ? (
                <Button
                  type="button"
                  disabled={transfer.busy}
                  onClick={async () => {
                    if (await transfer.run()) await refresh()
                  }}
                >
                  重试原请求
                </Button>
              ) : (
                <Button type="submit" disabled={blocked}>
                  {transfer.busy ? '保存中…' : '保存'}
                </Button>
              )}
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  )
}
