import { adminMessages as messages } from '@/i18n/messages/admin'
import { Alert } from '@openmera/ui/components/ui/alert'
import { ErrorToast } from '@openmera/ui/components/ui/toast-provider'
import { Button } from '@openmera/ui/components/ui/beui/button/base'

export function AdminError({ error, retry }: { error: string; retry?: () => void }) {
  if (!error) return null
  if (!retry) return <ErrorToast message={error} />
  return (
    <Alert className="mb-4 flex items-center justify-between gap-4">
      {error}
      <Button variant="ghost" size="sm" onClick={retry}>
        {messages.retry}
      </Button>
    </Alert>
  )
}
