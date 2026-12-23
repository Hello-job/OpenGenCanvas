import { imageGeneratorMessages } from '@/i18n/messages/image-generator'
import { useState } from 'react'
import { Link, useBlocker, useNavigate, useSearch } from '@tanstack/react-router'
import { CatalogBackLink } from '@/pages/tools/catalog'
import { CreationModePicker, WorkbenchMediaComposer } from '@/pages/workbench'
import { ImageExampleGallery } from './image-example-gallery'

export function SidebarImageWorkspace({
  userId,
  scopeId,
  personal,
  writable,
  busy,
  onBusy,
}: {
  userId: string
  scopeId: string
  personal: boolean
  writable: boolean
  busy: boolean
  onBusy: (value: boolean) => void
}) {
  const navigate = useNavigate()
  const category = useSearch({ strict: false, select: (search) => search.category })
  const [dirty, setDirty] = useState(false)
  useBlocker({
    shouldBlockFn: () => busy,
    enableBeforeUnload: busy || dirty,
  })
  return (
    <>
      <header className="flex h-12 shrink-0 items-center justify-between px-3 md:px-5">
        <CatalogBackLink scopeId={scopeId} fallback={imageGeneratorMessages.imageCategory} />
        <Link
          to="/tools/image-generator"
          search={{ scopeId, category }}
          className="inline-flex min-h-8 items-center rounded-lg px-2 text-soft hover:bg-nav-active"
        >
          {imageGeneratorMessages.templatesAndCreations}
        </Link>
      </header>
      <main className="flex min-h-0 min-w-0 flex-1 justify-center px-3 pt-2 pb-3 md:px-6 md:pt-6 md:pb-6">
        <WorkbenchMediaComposer
          kind="image"
          scopeId={scopeId}
          userId={userId}
          writable={writable}
          onBusyChange={onBusy}
          onDirtyChange={setDirty}
          imageExamples={(props) => <ImageExampleGallery {...props} />}
          modePicker={
            <CreationModePicker
              mode="image"
              scopeId={scopeId}
              personal={personal}
              locked={busy}
              onChange={(mode) => {
                if (mode !== 'image') void navigate({ to: '/workbench', search: { scopeId, mode } })
              }}
            />
          }
        />
      </main>
    </>
  )
}
