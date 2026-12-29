import type { ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { BrandLogo } from '@opengencanvas/ui/components/brand-logo'
import { ThemeSwitcher } from '@opengencanvas/ui/components/theme-switcher'

export function AuthLayout({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center px-6 py-10">
      <div className="absolute top-4 right-4">
        <ThemeSwitcher compact />
      </div>
      <section className="w-[min(360px,100%)] min-w-0 [&_.primary-button]:min-h-10 [&_.primary-button]:justify-center [&_form]:flex [&_form]:flex-col [&_form]:gap-6 [&_h1]:mt-10 [&_h1]:mb-6 [&_h1]:text-sm [&_h1]:font-medium [&_label]:flex [&_label]:flex-col [&_label]:gap-2 [&_label]:text-sm [&_p]:text-sm [&_p]:leading-[1.7] [&_p]:[overflow-wrap:anywhere]">
        <Link to="/" className="inline-flex min-h-8 items-center">
          <BrandLogo />
        </Link>
        <h1>{title}</h1>
        {children}
      </section>
    </main>
  )
}
