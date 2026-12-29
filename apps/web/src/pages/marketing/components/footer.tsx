import { Minus, Plus } from 'lucide-react'
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
  useCollapsible,
} from '@opengencanvas/ui/components/ui/beui/collapsible'
import { BrandLogo } from '@opengencanvas/ui/components/brand-logo'
import { Cta } from '@/pages/marketing/components/primitives'
import { containerClass, displayClass, headingClass, media } from '@/pages/marketing/content'
import { faqs, footerGroups, marketingMessages as messages } from '@/i18n/messages/marketing'
import { cn } from '@opengencanvas/ui/lib/utils'

function DisclosureMark() {
  const { open } = useCollapsible()
  const Icon = open ? Minus : Plus
  return <Icon aria-hidden className="ml-auto size-5 shrink-0 text-[#616161]" />
}
export function Faq() {
  return (
    <section id="faq" className="py-16 lg:py-24">
      <div className={cn(containerClass, 'flex flex-col gap-10 lg:flex-row lg:gap-24')}>
        <div className="flex shrink-0 flex-col items-start gap-6 lg:w-[300px]">
          <h2 className={cn(headingClass, 'lg:text-[32px]')}>Answers to your top questions</h2>
          <Cta
            href="/explore"
            arrow={false}
            className="h-12 border border-[#171717] bg-transparent px-5 text-sm text-[#171717] hover:bg-black/5"
          >
            {messages.exploreSkills}
          </Cta>
        </div>
        <div className="flex-1">
          {faqs.map(([question, answer]) => (
            <Collapsible key={question}>
              <CollapsibleTrigger className="min-h-[74px] gap-8 rounded-none px-2 py-6 text-base font-medium text-[#171717] hover:bg-transparent focus-visible:ring-[#616161]/40">
                {question}
                <DisclosureMark />
              </CollapsibleTrigger>
              <CollapsibleContent contentClassName="px-2 pb-6 text-sm leading-relaxed text-[#6d6d69]">
                {answer}
              </CollapsibleContent>
            </Collapsible>
          ))}
        </div>
      </div>
    </section>
  )
}
export function BottomCta() {
  return (
    <section className="relative overflow-hidden bg-[#171717] text-white">
      <img
        src={media('hero-v1.webp')}
        alt=""
        loading="lazy"
        className="absolute inset-0 size-full object-cover object-center opacity-55"
      />
      <div className="relative mx-auto flex max-w-[1280px] flex-col items-center px-8 py-24 text-center sm:py-32 lg:py-[20vh]">
        <h2 className={cn(displayClass, 'text-[40px] leading-tight md:text-[48px] lg:text-[55px]')}>
          Create with OpenGenCanvas
        </h2>
        <Cta className="mt-8" />
      </div>
    </section>
  )
}
function FooterLinks({ links }: { links: [string, string][] }) {
  return (
    <ul className="flex flex-col gap-1">
      {links.map(([name, href]) => (
        <li key={name}>
          <a
            href={href}
            className="inline-block min-h-6 text-sm leading-relaxed text-white/90 hover:text-[#adadad]"
          >
            {name}
          </a>
        </li>
      ))}
    </ul>
  )
}
export function MarketingFooter() {
  return (
    <footer className="bg-[#101010] py-16 text-white lg:py-20">
      <div className="mx-auto max-w-[1360px] px-8 lg:px-10">
        <div className="grid gap-12 lg:grid-cols-[360px_repeat(5,minmax(0,1fr))]">
          <div>
            <a href="/" aria-label="OpenGenCanvas" className="inline-flex min-h-11 items-center">
              <BrandLogo className="w-[168px] light:brightness-100" />
            </a>
            <p className="mt-8 max-w-[280px] text-sm leading-relaxed">
              {messages.footerDescription}
            </p>
          </div>
          {footerGroups.map(([title, links], index) => (
            <div key={title}>
              <div className="hidden lg:block">
                <h3 className={cn(displayClass, 'mb-4 text-base text-[#adadad]')}>{title}</h3>
                <FooterLinks links={links} />
              </div>
              <Collapsible defaultOpen={index === 0} className="border-b border-white/10 lg:hidden">
                <CollapsibleTrigger className="rounded-none px-0 py-4 font-semibold text-[#adadad] hover:bg-transparent">
                  {title}
                  <DisclosureMark />
                </CollapsibleTrigger>
                <CollapsibleContent contentClassName="pb-6">
                  <FooterLinks links={links} />
                </CollapsibleContent>
              </Collapsible>
            </div>
          ))}
        </div>
        <p className="mt-12 text-xs text-white/50">© OpenGenCanvas</p>
      </div>
    </footer>
  )
}
