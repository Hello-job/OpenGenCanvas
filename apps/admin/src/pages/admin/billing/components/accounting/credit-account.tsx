import { useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { PanelNavigationGuardContext } from '@opengencanvas/ui/hooks/use-panel-navigation-guard'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { CreditLedger } from '@opengencanvas/ui/components/credits/credit-ledger'
import { AdminHeading } from '@/pages/admin/components/page-heading'

export function AdminCreditAccount({
  userId,
  scopeId,
  name,
  grantOnly,
  initialAdjustment,
  onBack,
}: {
  userId: string
  scopeId: string
  name: string
  grantOnly?: boolean
  initialAdjustment?: boolean
  onBack: () => void
}) {
  const [guards] = useState(() => new Set<() => boolean | Promise<boolean>>())
  return (
    <PanelNavigationGuardContext.Provider value={guards}>
      <AdminHeading title={name}>
        <Button
          variant="ghost"
          onClick={async () => {
            for (const canLeave of guards) if (!(await canLeave())) return
            onBack()
          }}
        >
          <ArrowLeft className="size-3.5" aria-hidden />
          返回
        </Button>
      </AdminHeading>
      <div className="admin-ledger min-w-0 rounded-content bg-panel p-4 sm:p-5">
        <CreditLedger
          key={scopeId}
          userId={userId}
          scopeId={scopeId}
          admin
          initialAdjustment={initialAdjustment}
          grantRecipient={grantOnly ? name : undefined}
        />
      </div>
    </PanelNavigationGuardContext.Provider>
  )
}
