import { observeBrowserErrors } from '@opengencanvas/client/services/browser-errors'
import { migrateBrowserStorage } from '@opengencanvas/client/services/browser-storage-upgrade'
import { ToastProvider } from '@opengencanvas/ui/components/ui/toast-provider'
import { APIError, apiErrorMessage } from '@opengencanvas/client/services/api/auth'
import { createRouter } from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { routeTree } from '@/routeTree.gen'
import { ConfirmationProvider } from '@opengencanvas/ui/components/ui/confirmation-provider'

// FormError and editor notifications receive resolved API messages, including in recovered drafts.
const transientErrors = new Set(
  ['credit_insufficient', 'credit_run_limit', 'credit_quote_changed'].map(apiErrorMessage),
)

export function getRouter() {
  if (typeof window !== 'undefined') {
    observeBrowserErrors('web')
    migrateBrowserStorage()
  }
  // Created per router/request. Never share a server-side user's cache globally.
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 15_000,
        retry: (count, error) =>
          !(error instanceof APIError && [401, 403].includes(error.status)) && count < 1,
      },
    },
  })
  return createRouter({
    routeTree,
    scrollRestoration: true,
    Wrap: ({ children }) => (
      <QueryClientProvider client={queryClient}>
        <ToastProvider modalErrors transientErrors={transientErrors}>
          <ConfirmationProvider>{children}</ConfirmationProvider>
        </ToastProvider>
      </QueryClientProvider>
    ),
  })
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
