import { useState } from 'react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { cn } from '@opengencanvas/ui/lib/utils'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { studioCover } from '../studio-presets'
const styles = [
  ['真人', '都市写实', 'mm-half-narrated-live-action-short-drama'],
  ['真人', '古装', 'mm-chinese-style-short-drama-generator'],
  ['真人', '电影写实', 'mm-suspense-title-sequence-generator'],
  ['2D', '国漫', 'mm-half-narrated-2d-short-drama'],
  ['2D', '赛璐璐', 'mm-anime-pv-maker'],
  ['3D', '3D 动画', 'mm-half-narrated-3d-short-drama'],
] as const
const topics = {
  热门梗: ['时间循环', '身份谜局', '信息差', '失忆', '反套路'],
  故事背景: ['都市', '校园', '古代', '未来'],
  人设标签: ['普通人', '双重身份', '新人搭档', '天才少年'],
  观感偏好: ['轻松喜剧', '悬疑反转', '治愈温情'],
  受众偏好: ['全年龄', '青年', '亲子'],
  核心关系: ['同事', '家人', '宿敌', '搭档'],
} as const
export function StyleGrid({ value, onPick }: { value?: string; onPick: (s: string) => void }) {
  const [group, setGroup] = useState('全部')
  return (
    <>
      <div role="group" aria-label="风格分类" className="flex gap-1">
        {['全部', '真人', '2D', '3D'].map((g) => (
          <Button
            variant="ghost"
            key={g}
            aria-pressed={g === group}
            onClick={() => setGroup(g)}
            className={cn(g === group && 'bg-field')}
          >
            {g}
          </Button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {styles
          .filter((s) => group === '全部' || s[0] === group)
          .map(([, title, cover]) => (
            <button
              type="button"
              key={title}
              aria-pressed={title === value}
              onClick={() => onPick(title)}
              className="overflow-hidden rounded-xl bg-field text-left"
            >
              <img alt="" className="aspect-[4/3] w-full object-cover" src={studioCover(cover)} />
              <span className="block p-2">{title}</span>
            </button>
          ))}
      </div>
    </>
  )
}
export function TopicGrid({
  value,
  onChange,
}: {
  value: string[]
  onChange: (a: string[]) => void
}) {
  const [group, setGroup] = useState<keyof typeof topics>('热门梗')
  return (
    <>
      <div className="flex flex-wrap gap-1">
        {(Object.keys(topics) as (keyof typeof topics)[]).map((g) => (
          <Button key={g} variant="ghost" aria-pressed={group === g} onClick={() => setGroup(g)}>
            {g}
          </Button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {topics[group].map((t) => (
          <Button
            key={t}
            variant="secondary"
            aria-pressed={value.includes(t)}
            className={cn('rounded-full', value.includes(t) && 'ring-1 ring-foreground')}
            onClick={() =>
              onChange(value.includes(t) ? value.filter((v) => v !== t) : [...value, t])
            }
          >
            {t}
          </Button>
        ))}
      </div>
    </>
  )
}
export function ChoiceChip({
  label,
  value,
  values,
  onChange,
  disabled,
}: {
  label: string
  value?: string
  values: string[]
  onChange: (v: string) => void
  disabled: boolean
}) {
  const [open, setOpen] = useState(false)
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button type="button" size="sm" variant="ghost" disabled={disabled} aria-label={label}>
          {value ? label + ' ' + value : label}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          sideOffset={6}
          className="z-50 flex max-w-[min(22rem,94vw)] flex-wrap gap-1 rounded-2xl border border-line bg-popover p-2 shadow-panel"
        >
          {values.map((v) => (
            <Button
              type="button"
              key={v}
              size="sm"
              variant="ghost"
              aria-pressed={value === v}
              className={cn(value === v && 'bg-field')}
              onClick={() => {
                onChange(v)
                setOpen(false)
              }}
            >
              {v}
            </Button>
          ))}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
