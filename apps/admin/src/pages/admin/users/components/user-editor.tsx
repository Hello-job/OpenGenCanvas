import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { useState } from 'react'
import { Input } from '@/components/ui/beui/input'
import { FormSelect as Select } from '@/components/ui/form-select'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { roleOptionIcon } from '@/pages/admin/components/option-icons'
import { AdminField } from '@/pages/admin/components/form-fields'
import {
  EditorBody,
  EditorCancel,
  EditorDialog,
  EditorFooter,
} from '@/pages/admin/components/editor-dialog'
import type { User } from '@/lib/auth'

type EditorProps = {
  busy: boolean
  writable: boolean
  error: string
  close: () => void
}

export function NewUserEditor({
  busy,
  writable,
  error,
  close,
  create,
}: EditorProps & { create: (email: string) => Promise<void> }) {
  const [email, setEmail] = useState('')
  return (
    <EditorDialog size="sm" title="创建用户" dirty={!!email} busy={busy} close={close}>
      <form
        method="post"
        className="flex min-h-0 flex-1 flex-col"
        onSubmit={(event) => {
          event.preventDefault()
          if (writable) void create(email)
        }}
      >
        <EditorBody>
          <AdminField htmlFor="new-email">
            新用户邮箱
            <Input
              id="new-email"
              autoComplete="email"
              placeholder="name@example.com"
              name="email"
              type="email"
              required
              maxLength={254}
              disabled={!writable}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </AdminField>
          {error && <Alert>{error}</Alert>}
        </EditorBody>
        <EditorFooter>
          <EditorCancel disabled={busy} />
          <Button type="submit" disabled={!writable}>
            {busy ? '创建中…' : '创建'}
          </Button>
        </EditorFooter>
      </form>
    </EditorDialog>
  )
}

export function UserRoleEditor({
  user,
  busy,
  writable,
  error,
  close,
  save,
}: EditorProps & { user: User; save: (role: User['role']) => Promise<void> }) {
  const [role, setRole] = useState(user.role)
  return (
    <EditorDialog size="sm" title="用户权限" dirty={role !== user.role} busy={busy} close={close}>
      <form
        method="post"
        className="flex min-h-0 flex-1 flex-col"
        onSubmit={(event) => {
          event.preventDefault()
          if (writable && role !== user.role) void save(role)
        }}
      >
        <EditorBody>
          <p className="bg-admin-tint text-admin-emphasis mb-4 rounded-control px-3 py-2.5 wrap-anywhere">
            {user.email}
          </p>
          <AdminField>
            角色
            <Select
              aria-label={`${user.email} 的角色`}
              renderOptionIcon={roleOptionIcon}
              value={role}
              disabled={!writable}
              onValueChange={(value) => setRole(value as User['role'])}
            >
              <option value="user">普通用户</option>
              <option value="admin">管理员</option>
            </Select>
          </AdminField>
          {error && <Alert>{error}</Alert>}
        </EditorBody>
        <EditorFooter>
          <EditorCancel disabled={busy} />
          <Button type="submit" disabled={!writable || role === user.role}>
            {busy ? '保存中…' : '保存'}
          </Button>
        </EditorFooter>
      </form>
    </EditorDialog>
  )
}
