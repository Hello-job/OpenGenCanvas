import { useRef, useState } from 'react'
import { ChartNoAxesColumn, Plug, Settings2, UserRound, Wallet } from 'lucide-react'
import type { User } from '@/lib/auth'
import { cn } from '@opengencanvas/ui/lib/utils'
import { SettingsPanelLayout } from '@/layouts/settings-panel-layout'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { ThemeSetting } from '@opengencanvas/ui/components/theme-switcher'
import { CreditLedger } from '@opengencanvas/ui/components/credits/credit-ledger'
import { PanelNavigationGuardContext } from '@opengencanvas/ui/hooks/use-panel-navigation-guard'
import { AccountControls } from '@/pages/auth/components/account-controls'
import { AgentBudgetSetting } from '@/pages/auth/components/agent-budget-setting'
import { AccountUsage } from '@/pages/auth/components/account-usage'
import { ConnectionsPage } from '@/pages/connections/connections-page'
import { GoogleAccountConnection } from '@/pages/auth/components/google-account-connection'

export type AccountSettingsSection = 'general' | 'account' | 'usage' | 'credits' | 'connections'
const sections = [
  { id: 'general', label: '通用', icon: Settings2 },
  { id: 'account', label: '账号管理', icon: UserRound },
  { id: 'usage', label: '使用情况', icon: ChartNoAxesColumn },
  { id: 'credits', label: '积分', icon: Wallet },
  { id: 'connections', label: 'Agent 连接', icon: Plug },
] as const

export function AccountSettings({
  user,
  scopeId = `personal:${user.id}`,
  initialSection = 'general',
  onClose,
  restoreFocus,
}: {
  user: User
  scopeId?: string
  initialSection?: AccountSettingsSection
  onClose?: () => void
  restoreFocus?: () => void
}) {
  const [section, setSection] = useState(initialSection)
  const [guards] = useState(() => new Set<() => boolean | Promise<boolean>>())
  const checking = useRef(false)
  async function request(change: () => void) {
    if (checking.current) return
    checking.current = true
    try {
      for (const guard of guards) if (!(await guard())) return
      change()
    } finally {
      checking.current = false
    }
  }
  return (
    <PanelNavigationGuardContext.Provider value={guards}>
      <SettingsPanelLayout
        title="设置"
        navigationLabel="账户设置分区"
        onClose={onClose ? () => void request(onClose) : undefined}
        restoreFocus={restoreFocus}
        navigation={
          <>
            {sections.map(({ id, label, icon: Icon }) => (
              <Button
                key={id}
                variant="ghost"
                aria-current={section === id ? 'page' : undefined}
                className={cn(
                  'h-8 shrink-0 justify-start gap-2.5 rounded-lg px-3',
                  section === id && 'bg-nav-active text-nav-active-foreground hover:bg-nav-active',
                )}
                onClick={() => {
                  if (section !== id) void request(() => setSection(id))
                }}
              >
                <Icon className="size-3.5" />
                {label}
              </Button>
            ))}
          </>
        }
      >
        <h2 className="mb-8 pr-10 text-sm font-medium">
          {sections.find((item) => item.id === section)?.label}
        </h2>
        {section === 'general' && (
          <>
            <ThemeSetting />
            <AgentBudgetSetting key={user.id} userId={user.id} />
          </>
        )}
        {section === 'account' && (
          <>
            <AccountControls user={user} />
            <GoogleAccountConnection />
          </>
        )}
        {section === 'usage' && <AccountUsage userId={user.id} />}
        {section === 'credits' && <CreditLedger userId={user.id} scopeId={scopeId} />}
        {section === 'connections' && <ConnectionsPage embedded />}
      </SettingsPanelLayout>
    </PanelNavigationGuardContext.Provider>
  )
}
