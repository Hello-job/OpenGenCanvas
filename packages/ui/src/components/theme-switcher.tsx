import { Monitor, Moon, Palette, Sun } from 'lucide-react'
import { Tabs, TabsList, TabsTrigger } from '@opengencanvas/ui/components/ui/beui/tabs'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { useTheme } from '@opengencanvas/ui/hooks/use-theme'
import { themePreference } from '@opengencanvas/ui/lib/theme'

const options = [
  { value: 'dark', label: '深色', icon: Moon },
  { value: 'light', label: '浅色', icon: Sun },
  { value: 'system', label: '跟随系统', icon: Monitor },
] as const

export function ThemeSwitcher({ compact = false }: { compact?: boolean }) {
  const { preference, setTheme } = useTheme()
  const Icon = options.find((option) => option.value === preference)!.icon
  const control = (
    <Tabs
      value={preference}
      onValueChange={(value) => setTheme(themePreference(value))}
      variant="segment"
      className="w-auto shrink-0"
    >
      <TabsList aria-label="主题" className="w-auto gap-0 rounded-lg bg-contrast/5 p-0.5">
        {options.map(({ value, label, icon: OptionIcon }) => (
          <Tooltip key={value} content={label}>
            <TabsTrigger
              value={value}
              aria-label={label}
              className="size-8 p-0 [&_[data-tabs-label]]:text-foreground"
              indicatorClassName="rounded-[var(--radius-control)] bg-surface-hover shadow-sm light:bg-surface"
            >
              <OptionIcon className="size-3.5" aria-hidden="true" />
            </TabsTrigger>
          </Tooltip>
        ))}
      </TabsList>
    </Tabs>
  )
  if (!compact) return control
  return (
    <Popover.Root>
      <Tooltip content="外观" side="right">
        <Popover.Trigger asChild>
          <Button variant="ghost" size="icon" aria-label="外观">
            <Icon className="size-3.5" />
          </Button>
        </Popover.Trigger>
      </Tooltip>
      <Popover.Portal>
        <Popover.Content
          cornerRadius="menu"
          side="right"
          sideOffset={12}
          className="z-[1200] border border-border bg-popover p-2 shadow-panel"
        >
          {control}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

export function ThemeSetting() {
  return (
    <div className="flex min-h-11 items-center justify-between gap-3 px-2.5 text-sm">
      <span className="inline-flex items-center gap-2.5">
        <Palette className="size-3.5" aria-hidden="true" />
        主题
      </span>
      <ThemeSwitcher />
    </div>
  )
}
