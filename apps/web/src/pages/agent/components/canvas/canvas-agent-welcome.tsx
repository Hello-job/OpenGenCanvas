import { useState } from 'react'
import { ArrowRight, Clapperboard, Lightbulb, Palette, Repeat2, Sparkles } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { cn } from '@opengencanvas/ui/lib/utils'
import { AgentOrb } from '@/pages/agent/components/workspace/agent-orb'

import { studioSkills } from '@opengencanvas/client/lib/creative-studios'

const suggestions = [
  [
    {
      icon: Lightbulb,
      label: '看看下一步做什么',
      prompt: '请看一下当前画布内容，帮我判断最清晰的下一步创作方向。',
    },
    {
      icon: Sparkles,
      label: '找点视觉灵感',
      prompt: '请基于这个项目，帮我发散几个有潜力的视觉方向。',
    },
  ],
  [
    {
      icon: Clapperboard,
      label: '梳理分镜思路',
      prompt: '请根据当前画布，帮我梳理一版分镜思路。',
    },
    {
      icon: Palette,
      label: '探索画面风格',
      prompt: '请结合这个项目，提出几种适合的色彩和构图方案。',
    },
  ],
]

const studioSuggestions = {
  marketing: [
    [
      {
        icon: Lightbulb,
        label: '提炼商品卖点',
        prompt: '根据已选商品图和项目要求，提炼三个可由画面验证的卖点。',
      },
      {
        icon: Palette,
        label: '规划商品套图',
        prompt: '为当前商品规划主图、卖点图和场景图，先给我可编辑的方案。',
      },
    ],
    [
      {
        icon: Clapperboard,
        label: '设计广告开场',
        prompt: '为这个商品写三个短视频开场，分别标出画面和台词。',
      },
      {
        icon: Sparkles,
        label: '编排详情页',
        prompt: '按用户购买前想了解的问题排列商品详情页内容。',
      },
    ],
  ],
  drama: [
    [
      {
        icon: Clapperboard,
        label: '拆解分镜',
        prompt: '读取当前项目剧本，按场次给出分镜草稿，保留对白和镜头顺序。',
      },
      {
        icon: Palette,
        label: '整理角色',
        prompt: '根据已选剧本列出角色、关系和造型，缺失的信息标为待确认。',
      },
    ],
    [
      {
        icon: Lightbulb,
        label: '打磨开场',
        prompt: '根据当前项目的创作要求，给出两个不同的开场供我选择。',
      },
      {
        icon: Sparkles,
        label: '检查连续性',
        prompt: '检查当前剧本中的角色、场景和道具连续性，列出需要确认的镜头。',
      },
    ],
  ],
}

export function CanvasAgentWelcome({
  name,
  skill,
  disabled,
  onCompose,
}: {
  name?: string
  skill?: string
  disabled: boolean
  onCompose: (prompt: string) => Promise<void>
}) {
  const [group, setGroup] = useState(0)

  const marketing = skill === studioSkills.marketing
  const drama = skill === studioSkills.drama || skill === studioSkills['commerce-drama']
  const options = marketing
    ? studioSuggestions.marketing
    : drama
      ? studioSuggestions.drama
      : suggestions
  return (
    <div className="my-auto px-1 py-4 text-sm">
      <div className="mb-5 space-y-2">
        <div className="flex min-w-0 items-center gap-2 text-muted-foreground">
          <AgentOrb size={32} />
          <span className="truncate">{name ? `Hi ${name}!` : 'Hi!'}</span>
        </div>
        <h3 className="text-sm font-semibold">
          {marketing ? '营销 Agent' : drama ? '短剧 Agent' : '今天一起创作点什么？'}
        </h3>
      </div>
      <div className="grid gap-4" aria-live="polite">
        {options[group].map(({ icon: Icon, label, prompt }, index) => (
          <div key={label} className={cn('-my-2 py-2', !disabled && 'group/suggestion')}>
            <Button
              variant="outline"
              className={cn(
                'grid h-auto min-h-24 w-full grid-cols-1 content-start gap-2 rounded-[var(--radius-content)] p-3.5 text-left whitespace-normal active:bg-secondary',
                'motion-safe:translate-y-0 motion-safe:transition-[background-color,border-color,translate] motion-safe:duration-200 motion-safe:ease-out motion-safe:group-hover/suggestion:-translate-y-1',
                index === 0 ? '-rotate-2 bg-surface-raised' : 'rotate-2 border-line bg-surface-dim',
              )}
              disabled={disabled}
              onClick={() => void onCompose(prompt)}
            >
              <span className="flex items-center gap-2.5 font-medium">
                <Icon aria-hidden="true" className="size-3.5 shrink-0 text-soft" />
                <span className="min-w-0 flex-1">{label}</span>
                <ArrowRight
                  aria-hidden="true"
                  className="size-3.5 shrink-0 text-soft group-hover/suggestion:text-foreground motion-safe:translate-x-0 motion-safe:transition-[color,translate] motion-safe:duration-200 motion-safe:ease-out motion-safe:group-hover/suggestion:translate-x-1"
                />
              </span>
              <span className="leading-normal text-muted-foreground">{prompt}</span>
            </Button>
          </div>
        ))}
      </div>
      <div className="mt-2 flex justify-end">
        <IconButton
          aria-label="换一组建议"
          className="size-8 text-soft"
          onClick={() => setGroup((current) => (current + 1) % options.length)}
        >
          <Repeat2 aria-hidden="true" />
        </IconButton>
      </div>
    </div>
  )
}
