import { BrandLogo } from '@opengencanvas/ui/components/brand-logo'
import { useId, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { ThemeSwitcher } from '@opengencanvas/ui/components/theme-switcher'

export function AccountAccessLayout({
  title,
  children,
  hideTitle = false,
}: {
  title: string
  children: ReactNode
  hideTitle?: boolean
}) {
  const titleId = useId()

  return (
    <main className="relative grid min-h-dvh place-items-center bg-background px-6 py-16">
      <div className="absolute top-4 right-4 z-10">
        <ThemeSwitcher compact />
      </div>
      <section aria-labelledby={titleId} className="w-full max-w-[360px] min-w-0 text-sm">
        <header className="mb-10 flex flex-col items-center gap-4 text-center sm:mb-12">
          <Link to="/" className="inline-flex min-h-8 items-center rounded-sm">
            <BrandLogo className="w-40 sm:w-48" />
          </Link>
          <h1 id={titleId} className={hideTitle ? 'sr-only' : 'text-sm font-medium'}>
            {title}
          </h1>
        </header>
        {children}
      </section>
    </main>
  )
}
