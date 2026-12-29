import { adminMessages as messages } from '@/i18n/messages/admin'
import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { ErrorToast } from '@opengencanvas/ui/components/ui/toast-provider'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'

export function AdminError({ error, retry }: { error: string; retry?: () => void }) {
  if (!error) return null
  if (!retry) return <ErrorToast message={error} />
  return (
    <Alert className="bg-admin-cream mb-3 flex flex-wrap items-center justify-between gap-2 rounded-menu px-3 py-2 text-xs">
      {error}
      <Button variant="ghost" size="sm" onClick={retry}>
        {messages.retry}
      </Button>
    </Alert>
  )
}
