import { BrandLogo } from '@opengencanvas/ui/components/brand-logo'
import { ArrowRight, Play } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { marketingImage } from '@/lib/marketing/seo'
import { demo } from '@/pages/marketing/content'
import type { Film } from '@/pages/marketing/components/primitives'

export function Hero({ onFilm }: { onFilm: (film: Film) => void }) {
  return (
    <section className="relative isolate flex min-h-[min(92svh,1000px)] flex-col items-center justify-center overflow-hidden bg-neutral-950 px-4 pt-20 pb-32 text-white">
      <img
        src={marketingImage}
        fetchPriority="high"
        alt=""
        className="absolute inset-0 -z-20 size-full object-cover"
      />
      <div
        aria-hidden
        className="absolute inset-0 -z-10 bg-gradient-to-b from-black/35 via-black/10 to-black/60"
      />
      <h1>
        <BrandLogo className="w-64 max-w-full drop-shadow-lg md:w-[400px] light:brightness-100" />
      </h1>
      <div className="absolute inset-x-3 bottom-10 flex justify-center sm:bottom-16">
        <div className="flex flex-wrap items-center justify-center gap-2 rounded-2xl border border-white/15 bg-black/35 p-2 backdrop-blur-xl">
          <Button
            variant="ghost"
            onClick={() => onFilm(demo)}
            className="rounded-xl text-white hover:bg-white/10"
          >
            <Play className="size-3.5" />
            观看演示
          </Button>
          <a
            href="/workbench"
            className="flex h-10 items-center gap-2 rounded-xl bg-neutral-50 px-4 text-sm font-medium text-neutral-950 hover:bg-neutral-200"
          >
            开始创作
            <ArrowRight className="size-3.5" />
          </a>
        </div>
      </div>
    </section>
  )
}
