import type { User } from '@/lib/auth'
import { PlatformLayout } from '@/layouts/platform-layout'
import { AccountSettings } from '@/pages/auth/components/account-settings'

export function AccountForm({ user }: { user: User }) {
  return (
    <PlatformLayout user={user} contained>
      <AccountSettings
        user={user}
        initialSection={
          typeof window !== 'undefined' && window.location.hash === '#budget'
            ? 'general'
            : 'account'
        }
      />
    </PlatformLayout>
  )
}
