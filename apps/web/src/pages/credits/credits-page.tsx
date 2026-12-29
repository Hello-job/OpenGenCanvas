import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { PlatformLayout } from '@/layouts/platform-layout'
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
} from '@opengencanvas/ui/components/ui/beui/select'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { listScopes } from '@opengencanvas/client/services/api/teams'
import { CreditLedger } from '@opengencanvas/ui/components/credits/credit-ledger'
import type { User } from '@/lib/auth'
export function CreditsPage({ user, scopeId }: { user: User; scopeId?: string }) {
  const navigate = useNavigate()
  const id = scopeId ?? `personal:${user.id}`
  const scopes = useQuery({
    queryKey: ['resource-scopes', user.id],
    queryFn: ({ signal }) => listScopes(signal),
    retry: false,
  })
  return (
    <PlatformLayout user={user} scopeId={id}>
      <main className="w-full flex-1 p-6 max-[600px]:p-4">
        <div className="mb-6 flex items-center justify-between gap-4">
          <h1 className="text-sm font-medium">积分</h1>
          <div className="flex items-center gap-2 text-sm">
            <span>查看钱包</span>
            <Select
              value={id}
              disabled={!scopes.data || scopes.isError}
              onValueChange={(next) => void navigate({ to: '/credits', search: { scopeId: next } })}
            >
              <SelectTrigger aria-label="查看钱包" className="w-40">
                <span className="truncate">
                  {scopes.data?.scopes.find((s) => s.id === id)?.name ??
                    (id.startsWith('personal:') ? '个人空间' : '团队空间')}
                </span>
              </SelectTrigger>
              <SelectContent>
                {scopes.data?.scopes.map((scope) => (
                  <SelectItem key={scope.id} value={scope.id}>
                    {scope.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <FormError>{scopes.error?.message}</FormError>
        <CreditLedger key={id} userId={user.id} scopeId={id} />
      </main>
    </PlatformLayout>
  )
}
