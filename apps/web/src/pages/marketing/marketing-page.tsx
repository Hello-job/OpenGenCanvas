import { useState } from 'react'
import type { AnnouncementFeed } from '@opengencanvas/client/types/announcement'
import { HomeAnnouncement } from '@/pages/marketing/components/home-announcement'
import { MarketingHeader } from '@/pages/marketing/components/header'
import { Hero } from '@/pages/marketing/components/hero'
import { Products } from '@/pages/marketing/components/products'
import { Models, ToolCatalog, Workflows } from '@/pages/marketing/components/showcase'
import { Originals, Teams, UseCases } from '@/pages/marketing/components/stories'
import { Pricing } from '@/pages/marketing/components/pricing'
import { BottomCta, Faq, MarketingFooter } from '@/pages/marketing/components/footer'
import { FilmDialog, type Film } from '@/pages/marketing/components/primitives'
import { GoogleSignIn } from '@/pages/auth/components/google-sign-in'

export function MarketingPage({
  announcement,
  signedIn,
}: {
  announcement: AnnouncementFeed | null
  signedIn: boolean
}) {
  const [film, setFilm] = useState<Film | null>(null)
  return (
    <div
      data-marketing-page
      lang="en"
      className="relative min-h-dvh overflow-x-clip bg-[#fafafa] [font-family:system-ui,Arial,sans-serif] [font-feature-settings:'ss02'] text-sm text-[#171717] antialiased [--color-card:#fff] [--color-contrast:#111] [--color-foreground:#191919] [--color-muted-foreground:#191919] [--color-primary-foreground:#fff] [--color-primary:#191919] [&_button]:cursor-pointer [&_button:disabled]:cursor-default [&_input]:text-sm"
    >
      <a
        href="#main-content"
        className="sr-only z-[100] rounded-lg bg-white p-3 text-black focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>
      <HomeAnnouncement initial={announcement} />
      <div className="relative">
        <MarketingHeader signedIn={signedIn} />
        <main id="main-content">
          <Hero onFilm={setFilm} />
          <Products onFilm={setFilm} />
          <Models />
          <Workflows />
          <ToolCatalog />
          <UseCases />
          <Originals onFilm={setFilm} />
          <Teams />
          <Pricing />
          <Faq />
          <BottomCta />
        </main>
      </div>
      <MarketingFooter />
      <FilmDialog film={film} onClose={() => setFilm(null)} />
      {!signedIn && <GoogleSignIn mode="one-tap" />}
    </div>
  )
}
