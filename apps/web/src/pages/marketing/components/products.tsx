import { useState } from 'react'
import {
  ArrowRight,
  Image,
  Video,
  Box,
  Workflow,
  BookOpen,
  Code,
  History,
  Play,
} from 'lucide-react'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@opengencanvas/ui/components/ui/beui/tabs'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { PreviewVideo, SectionHeading, type Film } from '@/pages/marketing/components/primitives'
import { demo, displayClass, exampleMedia } from '@/pages/marketing/content'
import { productTabs, marketingMessages as messages } from '@/i18n/messages/marketing'
import { cn } from '@opengencanvas/ui/lib/utils'

const icons: Record<string, typeof Image> = {
  images: Image,
  video: Video,
  '3d': Box,
  canvas: Workflow,
  book: BookOpen,
  code: Code,
  history: History,
  play: Play,
}
export function Products({ onFilm }: { onFilm: (film: Film) => void }) {
  const [tab, setTab] = useState('creative-suite')
  const [item, setItem] = useState(0)
  return (
    <section id="products" className="mx-auto w-full max-w-[1536px] py-16 sm:py-20 lg:py-[12vh]">
      <SectionHeading
        center
        title="One place to create anything"
        description={messages.productDescription}
        className="mb-14 lg:mb-14"
      />
      <Tabs
        value={tab}
        onValueChange={(value) => {
          setTab(value)
          setItem(0)
        }}
      >
        <div className="mx-auto mb-6 w-fit max-w-[calc(100%-64px)]">
          <TabsList
            aria-label="Products"
            className="gap-0 bg-white p-1"
            wrapperClassName="rounded-full bg-white"
          >
            {productTabs.map((product) => (
              <TabsTrigger
                key={product.id}
                value={product.id}
                indicatorClassName="bg-[#191919]"
                className="h-11 gap-2 px-6 text-sm font-normal text-[#111] hover:text-[#111] [&_[data-tabs-label]]:text-white"
              >
                {product.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        <div className="mx-auto w-full max-w-[1360px] px-5 sm:px-8">
          {productTabs.map((product) => {
            const current = product.id === tab ? item : 0
            const selection = product.items[current]
            return (
              <TabsContent
                key={product.id}
                value={product.id}
                className="mt-0 overflow-hidden rounded-xl bg-[#232323] text-white focus-visible:ring-[#adadad]/40"
              >
                <div className="relative flex h-[600px] flex-col sm:h-[650px]">
                  <div className="relative mx-8 mt-8 h-[350px] shrink-0 overflow-hidden rounded-lg xl:absolute xl:inset-0 xl:m-0 xl:h-full xl:rounded-none">
                    <PreviewVideo
                      key={selection.clip}
                      {...exampleMedia(selection.clip)}
                      active={product.id === tab}
                      className="absolute inset-0 size-full object-cover"
                    />
                    <div
                      aria-hidden
                      className="pointer-events-none absolute inset-y-0 left-0 hidden w-[500px] bg-linear-to-r from-[#232323] via-[#232323]/95 to-transparent xl:block"
                    />
                  </div>
                  <div className="relative z-10 flex min-h-0 flex-1 flex-col justify-end gap-5 overflow-hidden p-8 pt-0 xl:h-full xl:w-[400px] xl:flex-initial xl:justify-between xl:overflow-visible xl:p-10">
                    <div>
                      <h3 className={cn(displayClass, 'text-lg leading-snug xl:text-xl')}>
                        {product.title}
                      </h3>

                      <p className="mt-2 text-sm leading-relaxed text-white/70">
                        {product.description}
                      </p>
                      <div className="mt-4 flex items-center gap-6">
                        {product.id === 'creative-suite' ? (
                          <Button
                            variant="ghost"
                            onClick={() => onFilm(demo)}
                            className="h-8 gap-2 rounded-none px-0 text-sm font-medium text-white hover:bg-transparent hover:underline"
                          >
                            {product.cta}
                            <ArrowRight className="size-4" aria-hidden />
                          </Button>
                        ) : (
                          <a
                            href={product.href}
                            className="inline-flex min-h-8 items-center gap-2 text-sm font-medium hover:underline"
                          >
                            {product.cta}
                            <ArrowRight className="size-4" aria-hidden />
                          </a>
                        )}
                      </div>
                    </div>
                    <div className="hidden max-h-[400px] overflow-y-auto xl:block">
                      {product.items.map((entry, index) => {
                        const Icon = icons[entry.icon] ?? Image
                        return (
                          <Button
                            key={entry.name}
                            variant="ghost"
                            onClick={() => setItem(index)}
                            aria-pressed={current === index}
                            className="flex h-auto min-h-12 w-full flex-col items-start rounded-none px-0 py-3 text-left text-white hover:bg-transparent hover:text-white/80"
                          >
                            <span className={cn(displayClass, 'flex items-center gap-3 text-base')}>
                              <Icon aria-hidden className="size-5" />
                              {entry.name}
                            </span>
                            {current === index && entry.description && (
                              <>
                                <p className="mt-3 text-sm leading-relaxed text-white/70">
                                  {entry.description}
                                </p>
                                <span className="mt-4 block h-px w-full bg-white/30">
                                  <span className="block h-px w-2/5 bg-white" />
                                </span>
                              </>
                            )}
                          </Button>
                        )
                      })}
                    </div>
                  </div>
                </div>
              </TabsContent>
            )
          })}
        </div>
      </Tabs>
    </section>
  )
}
