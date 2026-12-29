import { loginHref } from '@opengencanvas/client/lib/auth/login-redirect'
import { Pencil, Plus, Coins, Power, KeyRound, Users } from 'lucide-react'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRowHeader,
} from '@/components/ui/table'
import { adminMessages } from '@/i18n/messages/admin'
import { FormSelect } from '@/components/ui/form-select'
import { roleOptionIcon } from '@/pages/admin/components/option-icons'
import { StatusBadge } from '@/pages/admin/components/status-badge'
import { OverviewFilter } from '../components/overview'
import { workspaceMessages as w } from '@/i18n/messages/workspace'
import {
  AdminTablePanel,
  AdminToolbar,
  AdminSearch,
  AdminRefresh,
} from '@/pages/admin/components/list-layout'
import { AdminCreditAccount } from '@/pages/admin/billing/components/accounting/credit-account'
import { AdminActions } from '@/pages/admin/components/actions-menu'
import { NewUserEditor, UserRoleEditor } from './components/user-editor'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Input } from '@/components/ui/beui/input'
import { PrimaryButton } from '@opengencanvas/ui/components/ui/button'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, useRef } from 'react'
import type { components } from '@opengencanvas/contracts'
import { APIError } from '@opengencanvas/client/services/api/auth'
import {
  listAdminUsers,
  createAdminUser,
  updateAdminUser,
  resetAdminUserPassword,
} from './services/users'
import type { User } from '@/lib/auth'
import { AdminError } from '@/pages/admin/components/request-error'
import { AdminHeading } from '@/pages/admin/components/page-heading'
import { Pagination } from '@/pages/admin/components/pagination'
import { UserAvatar } from '@opengencanvas/ui/components/auth/user-avatar'

type PermissionChange = Omit<components['schemas']['UserUpdate'], 'version'>

export function UsersAdmin({ self }: { self: User }) {
  const confirmAction = useAppConfirmation()

  const client = useQueryClient()
  const [offset, setOffset] = useState(0),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [setup, setSetup] = useState(''),
    [copied, setCopied] = useState(false)
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<User | null>(null)
  const [creditUser, setCreditUser] = useState<User | null>(null)
  const running = useRef(false)
  const users = useQuery({
    queryKey: ['admin-users', offset],
    queryFn: () => listAdminUsers(offset),
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: 'always',
  })
  const [keyword, setKeyword] = useState('')
  const [role, setRole] = useState('')
  const [status, setStatus] = useState<'all' | 'normal' | 'disabled'>('all')
  const t = adminMessages.userList
  const pageUsers = users.data?.users ?? []
  const matching = pageUsers.filter(
    (row) =>
      (!role || row.role === role) &&
      row.email.toLowerCase().includes(keyword.trim().toLowerCase()),
  )
  const disabledCount = matching.filter((row) => row.disabled).length
  const rows = matching.filter(
    (row) => status === 'all' || row.disabled === (status === 'disabled'),
  )
  const writable = !!users.data && !users.isError && !users.isFetching && !busy
  const staleRole =
    editing !== null &&
    users.data?.users.find((user) => user.id === editing.id)?.version !== editing.version
  async function action(work: () => Promise<void>) {
    if (running.current || !writable) return false
    running.current = true
    setBusy(true)
    setError('')
    setSetup('')
    setCopied(false)
    try {
      await work()
      await client.invalidateQueries({ queryKey: ['admin-users'] })
      return true
    } catch (error) {
      setError(error instanceof Error ? error.message : '操作失败')
      if (error instanceof APIError && error.code === 'account_version_conflict')
        await client.invalidateQueries({ queryKey: ['admin-users'] })
      return false
    } finally {
      running.current = false
      setBusy(false)
    }
  }
  async function update(user: User, change: PermissionChange) {
    if (!writable || !(await confirmAction(`确定更新 ${user.email} 的权限？该账户需要重新登录。`)))
      return
    const success = await action(async () => {
      await updateAdminUser(user.id, { ...change, version: user.version })
      if (user.id === self.id) window.location.assign(loginHref())
    })
    if (success) setEditing(null)
  }
  if (creditUser)
    return (
      <AdminCreditAccount
        userId={self.id}
        scopeId={`personal:${creditUser.id}`}
        name={creditUser.email}
        grantOnly
        onBack={() => setCreditUser(null)}
      />
    )
  return (
    <>
      <AdminHeading
        title="用户"
        summary={
          users.data &&
          t.summary(pageUsers.length, pageUsers.filter((row) => row.role === 'admin').length)
        }
      >
        <AdminRefresh disabled={busy || users.isFetching} onClick={() => void users.refetch()} />
        <PrimaryButton
          type="button"
          disabled={!writable}
          onClick={() => {
            setError('')
            setCreating(true)
          }}
        >
          <Plus className="size-3.5" aria-hidden />
          创建用户
        </PrimaryButton>
      </AdminHeading>
      <AdminError
        error={error || (users.error instanceof Error ? users.error.message : '')}
        retry={() => void users.refetch()}
      />
      {setup && (
        <section
          className="mb-5 flex shrink-0 flex-wrap items-end gap-3 rounded-lg border border-admin-line bg-admin-surface p-4 [&_label]:min-w-0 [&_label]:flex-1 [&_label]:basis-64 [&_label]:space-y-2"
          aria-label="设置密码链接"
        >
          <label>
            设置密码链接（1 小时内有效，仅可使用一次）
            <Input readOnly value={setup} onFocus={(e) => e.target.select()} />
          </label>
          <Button
            variant="ghost"
            size="sm"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(setup)
                setCopied(true)
              } catch {
                setError('请手动复制链接')
              }
            }}
          >
            {copied ? '已复制' : '复制'}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setSetup('')}>
            关闭
          </Button>
        </section>
      )}
      <OverviewFilter
        label={t.status}
        value={status}
        onChange={setStatus}
        options={[
          { value: 'all', label: w.pageUsers, count: users.data ? matching.length : undefined },
          {
            value: 'normal',
            label: w.pageActive,
            count: users.data ? matching.length - disabledCount : undefined,
          },
          {
            value: 'disabled',
            label: w.pageDisabled,
            count: users.data ? disabledCount : undefined,
          },
        ]}
      />
      <AdminToolbar>
        <div className="ms-auto flex min-w-0 flex-wrap items-center gap-2 max-sm:w-full">
          <AdminSearch
            aria-label={t.search}
            placeholder={t.search}
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
          />
          <FormSelect
            aria-label={t.role}
            value={role}
            onValueChange={setRole}
            renderOptionIcon={roleOptionIcon}
          >
            <option value="">{t.allRoles}</option>
            <option value="admin">{t.admin}</option>
            <option value="user">{t.user}</option>
          </FormSelect>
        </div>
      </AdminToolbar>
      <AdminTablePanel
        label="用户列表"
        loading={users.isPending}
        empty={!rows.length && !users.isError}
        icon={Users}
        footer={
          <Pagination
            page={offset / 50}
            hasNext={!users.isError && (users.data?.users.length ?? 0) >= 50}
            disabled={busy || users.isFetching}
            onChange={(page) => setOffset(page * 50)}
          />
        }
      >
        <Table className="admin-stacked-table admin-user-table">
          <TableHeader className="max-md:sr-only">
            <tr>
              <TableHead>邮箱</TableHead>

              <TableHead>状态</TableHead>
              <TableHead>{t.created}</TableHead>
              <TableHead className="w-24 text-right">操作</TableHead>
            </tr>
          </TableHeader>
          <TableBody>
            {rows.map((user) => (
              <tr key={user.id}>
                <TableRowHeader>
                  <span className="flex items-center gap-2.5">
                    <UserAvatar
                      userId={user.id}
                      name={user.email}
                      className="size-7"
                      aria-hidden="true"
                    />
                    <span className="max-w-[min(16rem,40vw)] truncate" title={user.email}>
                      {user.email}
                      <span className="block text-xs text-muted-foreground">
                        {user.role === 'admin' ? t.admin : t.user}
                      </span>
                    </span>
                  </span>
                </TableRowHeader>

                <TableCell>
                  <StatusBadge tone={user.disabled ? 'error' : 'success'}>
                    {user.disabled ? t.disabled : t.normal}
                  </StatusBadge>
                </TableCell>
                <TableCell>
                  <span className="mr-2 md:hidden">{t.created}</span>
                  <time dateTime={user.createdAt}>
                    {new Date(user.createdAt).toLocaleDateString('zh-CN')}
                  </time>
                </TableCell>
                <TableCell>
                  <div className="flex justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`编辑 ${user.email} 的权限`}
                      disabled={!writable}
                      onClick={() => {
                        setError('')
                        setEditing(user)
                      }}
                    >
                      <Pencil className="size-3.5" aria-hidden />
                    </Button>
                    <AdminActions
                      label={`${user.email} 用户操作`}
                      disabled={!writable}
                      actions={[
                        {
                          label: w.addCredit,
                          icon: Coins,
                          disabled: user.disabled,
                          onSelect: () => setCreditUser(user),
                        },
                        {
                          label: user.disabled ? '启用' : '禁用',
                          icon: Power,
                          onSelect: () => {
                            void update(user, { disabled: !user.disabled })
                          },
                        },
                        ...(user.role === 'user' && !user.disabled
                          ? [
                              {
                                label: '重置密码',
                                icon: KeyRound,
                                onSelect: async () => {
                                  if (
                                    !(await confirmAction(
                                      `为 ${user.email} 重置密码？现有登录会话将失效。`,
                                    ))
                                  )
                                    return
                                  void action(async () => {
                                    const result = await resetAdminUserPassword(user.id)
                                    setSetup(result.setupUrl)
                                  })
                                },
                              },
                            ]
                          : []),
                      ]}
                    />
                  </div>
                </TableCell>
              </tr>
            ))}
          </TableBody>
        </Table>
      </AdminTablePanel>
      {creating && (
        <NewUserEditor
          busy={busy}
          writable={writable}
          error={error || (users.isError ? '用户读取失败，请重新载入' : '')}
          close={() => setCreating(false)}
          create={async (email) => {
            const success = await action(async () => {
              const result = await createAdminUser(email)
              setSetup(result.setupUrl)
              setOffset(0)
            })
            if (success) setCreating(false)
          }}
        />
      )}
      {editing && (
        <UserRoleEditor
          key={editing.id}
          user={editing}
          busy={busy}
          writable={writable && !staleRole}
          error={
            staleRole
              ? '用户权限已更新，请关闭编辑后核对最新状态'
              : error || (users.isError ? '用户读取失败，请重新载入' : '')
          }
          close={() => setEditing(null)}
          save={(role) => update(editing, { role })}
        />
      )}
    </>
  )
}
