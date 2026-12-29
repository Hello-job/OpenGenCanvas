import { useState } from 'react'
import { RadioGroup, RadioGroupItem } from '@/components/ui/beui/radio'
import { Cta } from '@/pages/marketing/components/primitives'
import { containerClass, displayClass, headingClass } from '@/pages/marketing/content'
import { creditOptions, marketingMessages as messages } from '@/i18n/messages/marketing'
import { cn } from '@opengencanvas/ui/lib/utils'

export function Pricing() {
  const [team, setTeam] = useState('individual')
  const options = team === 'teams' ? creditOptions.teams : creditOptions.individual
  return (
    <section
      id="pricing"
      className={cn(containerClass, 'py-16 text-[#191919] sm:py-20 lg:py-[12vh]')}
    >
      <h2 className={cn(headingClass, 'text-center')}>{messages.pricingTitle}</h2>
      <div className="mt-10 mb-8 flex flex-col items-center justify-between gap-6 md:flex-row">
        <RadioGroup
          value={team}
          onValueChange={setTeam}
          aria-label={messages.wallet}
          orientation="horizontal"
          className="inline-flex w-fit gap-0 rounded-full border border-black/10 bg-white p-1"
        >
          {['individual', 'teams'].map((value) => (
            <RadioGroupItem
              key={value}
              value={value}
              variant="card"
              label={value === 'individual' ? messages.personal : messages.teams}
              className={cn(
                'min-h-10 w-auto rounded-full px-6 py-2 [&>svg]:hidden',
                team === value ? 'bg-[#191919] text-white' : 'text-[#191919]',
              )}
            />
          ))}
        </RadioGroup>
        <p className="max-w-xl text-sm leading-relaxed text-[#525252]">
          {messages.pricingDescription}
        </p>
      </div>
      <div className={cn('grid gap-4', team === 'teams' ? 'md:grid-cols-2' : 'md:grid-cols-3')}>
        {options.map(({ title, description, cta, href }) => (
          <article key={title} className="flex flex-col rounded-xl border border-black/20 p-6">
            <h3 className={cn(displayClass, 'text-xl')}>{title}</h3>
            <p className="mt-3 mb-8 flex-1 text-sm leading-relaxed text-[#525252]">{description}</p>
            <Cta href={href} arrow={false} className="h-10 w-full px-3 text-sm">
              {cta}
            </Cta>
          </article>
        ))}
      </div>
    </section>
  )
}
