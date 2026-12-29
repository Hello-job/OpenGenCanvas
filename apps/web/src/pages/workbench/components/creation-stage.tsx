import type { ReactNode } from 'react'
import {
  ImageIcon,
  VideoIcon,
  WorkbenchIcon,
} from '@opengencanvas/ui/components/icons/product-icons'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@opengencanvas/ui/components/ui/beui/tabs'
import { cn } from '@opengencanvas/ui/lib/utils'
import { workbenchMediaMessages as messages } from '@/i18n/messages/workbench-media'
import type { CreationMode } from '@/lib/workbench/modes'
import { AgentOrb } from '@/pages/agent/components/workspace/agent-orb'
import './creation-stage.css'

const homeModes = ['agent', 'image', 'video'] as const
const panelClassName = 'mt-4 min-h-[158px] rounded-[var(--radius-dialog)] md:mt-5'
const modeStyles = {
  agent: { icon: WorkbenchIcon, tint: 'bg-creation-agent' },
  image: { icon: ImageIcon, tint: 'bg-creation-image' },
  video: { icon: VideoIcon, tint: 'bg-creation-video' },
  digitalHuman: { tint: 'bg-creation-avatar' },
  music: { tint: 'bg-creation-music' },
  audio: { tint: 'bg-creation-audio' },
} as const

export function CreationStage({
  mode,
  personal,
  locked,
  onChange,
  children,
  shortcuts,
}: {
  mode: CreationMode
  personal: boolean
  locked: boolean
  onChange: (mode: CreationMode) => void
  children: ReactNode
  shortcuts?: ReactNode
}) {
  const modes = homeModes.filter((key) => personal || key !== 'agent')
  return (
    <section className="@container relative isolate mx-auto max-w-[1536px] px-3 pt-5 pb-5 sm:px-6 md:pt-10 md:pb-7 lg:px-8">
      <div
        aria-hidden
        className={cn(
          'creation-horizon pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-full max-h-[480px] rounded-[var(--radius-dialog)] transition-colors duration-500 ease-out motion-reduce:transition-none light:opacity-45',
          modeStyles[mode].tint,
        )}
      />
      <header className="flex min-h-12 items-center justify-center gap-3">
        <AgentOrb size={40} />
        <h1 className="font-semibold">{messages.greeting}</h1>
      </header>
      <Tabs
        value={mode}
        onValueChange={(value) => {
          const next = modes.find((key) => key === value)
          if (next && next !== mode && !locked) onChange(next)
        }}
        className="mx-auto mt-4 max-w-[1010px] md:mt-5"
      >
        <TabsList
          aria-label={messages.creationType}
          wrapperClassName={cn('mx-auto', personal ? 'max-w-[316px]' : 'max-w-[216px]')}
          className="grid w-full auto-cols-fr grid-flow-col gap-0 border border-line p-0.5"
        >
          {modes.map((key) => {
            const Icon = modeStyles[key].icon
            return (
              <TabsTrigger
                key={key}
                value={key}
                aria-label={messages.modes[key]}
                disabled={locked}
                className="h-9 gap-1.5 px-0 font-normal focus-visible:[outline:1px_solid_var(--color-ring)] disabled:opacity-60"
                indicatorClassName="border border-border bg-secondary shadow-control"
              >
                <Icon aria-hidden className="hidden size-3.5 @min-[500px]:block" />
                {messages.modes[key]}
              </TabsTrigger>
            )
          })}
        </TabsList>
        {modes.some((key) => key === mode) ? (
          <TabsContent value={mode} className={panelClassName}>
            {children}
          </TabsContent>
        ) : (
          <section key={mode} aria-label={messages.modes[mode]} className={panelClassName}>
            {children}
          </section>
        )}
      </Tabs>
      {shortcuts}
    </section>
  )
}
