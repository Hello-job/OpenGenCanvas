import { lazy, Suspense } from 'react'
import type { CatalogUtility } from './catalog-entries'
import { catalogMessages as copy } from '@/i18n/messages/tool-catalog'
import { SmartEditPage } from '@/pages/tools/smart-edit/smart-edit-page'
import { ImageShortcutDialog } from './image-shortcut-dialog'
import type { CatalogGroup, ImageShortcut } from '@opengencanvas/client/lib/tool-catalog'
import type { User } from '@/lib/auth'
import { PlatformLayout } from '@/layouts/platform-layout'
import { useNavigate } from '@tanstack/react-router'
import { ToolCatalog } from '@/pages/tools/catalog/tool-catalog'

const UtilityDialog = lazy(() => import('./utility-dialog'))
export function ToolCatalogPage({
  user,
  scopeId,
  category,
  shortcut,
  utility,
  mixed,
  job,
  result,
}: {
  user: User
  scopeId?: string
  job?: string
  mixed?: boolean
  result?: { canvasId: string; nodeId: string }
  utility?: CatalogUtility
  shortcut?: ImageShortcut
  category?: CatalogGroup
}) {
  const navigate = useNavigate()
  if (shortcut?.id === 'studio' && !result)
    return (
      <SmartEditPage
        key={JSON.stringify([scopeId, mixed])}
        user={user}
        scopeId={scopeId ?? `personal:${user.id}`}
        mixed={!!mixed}
        job={job}
        category={category}
      />
    )
  return (
    <PlatformLayout user={user} scopeId={scopeId}>
      <main className="mx-auto w-full max-w-[1600px] px-4 pb-10 md:px-8">
        <h1 className="grid h-28 place-items-center bg-[radial-gradient(ellipse_at_50%_0%,color-mix(in_srgb,var(--color-primary)_8%,transparent),transparent_70%)] text-sm font-semibold md:h-36">
          {copy.title}
        </h1>
        <ToolCatalog
          scopeId={scopeId}
          category={category}
          onCategory={(next) =>
            void navigate({
              to: '/ai-tools',
              search: { scopeId, category: next === '全部' ? undefined : next },
            })
          }
        />
      </main>
      {utility && (
        <Suspense fallback={null}>
          <UtilityDialog
            key={utility}
            utility={utility}
            userId={user.id}
            scopeId={scopeId ?? `personal:${user.id}`}
            category={category}
            onClose={() =>
              void navigate({
                to: '/ai-tools',
                search: { category, scopeId },
                replace: true,
                resetScroll: false,
              })
            }
          />
        </Suspense>
      )}
      {shortcut && (
        <ImageShortcutDialog
          key={shortcut.id}
          tool={shortcut}
          result={result}
          reverseJob={shortcut.id === 'reverse' ? job : undefined}
          category={category}
          userId={user.id}
          scopeId={scopeId ?? `personal:${user.id}`}
          onClose={() =>
            void navigate({ to: '/ai-tools', search: { category, scopeId }, replace: true })
          }
        />
      )}
    </PlatformLayout>
  )
}
