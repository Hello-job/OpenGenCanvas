import type { ReactNode } from 'react'
import {
  Bot,
  Check,
  ChevronDown,
  Film,
  Image as ImageIcon,
  Paperclip,
  ShoppingBag,
  UserRound,
  Settings2,
  WandSparkles,
} from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu'
import { MarketingStyle } from './marketing-style'
import { StudioMaterial } from './studio-material'
import type { useImageToolReferences } from '@/lib/media/hooks/use-image-tool-references'

const types = [
  ['视频生成', Film],
  ['图片生成', ImageIcon],
  ['Agent 模式', Bot],
] as const
export type MarketingType = (typeof types)[number][0]
export function MarketingComposer({
  type,
  onType,
  disabled,
  scopeId,
  userId,
  product,
  actor,
  style,
  onStyle,
  editor,
  submit,
  params,
  onSources,
  onProject,
  hasSources,
}: {
  type: MarketingType
  onType: (v: MarketingType) => void
  disabled: boolean
  scopeId: string
  userId: string
  product: ReturnType<typeof useImageToolReferences>
  actor: ReturnType<typeof useImageToolReferences>
  style?: string
  onStyle: (v: string) => void
  editor: ReactNode
  submit: ReactNode
  params: ReactNode
  onSources: () => void
  onProject: () => void
  hasSources: boolean
}) {
  const agent = type === 'Agent 模式'
  const Icon = types.find(([name]) => name === type)![1]
  return (
    <>
      <div className="flex flex-wrap items-stretch gap-2 md:flex-nowrap">
        {!agent && (
          <>
            <MarketingStyle
              image={type === '图片生成'}
              value={style}
              disabled={disabled}
              onChange={onStyle}
            />
            <StudioMaterial
              label="商品"
              refs={product}
              disabled={disabled}
              userId={userId}
              scopeId={scopeId}
              icon={<ShoppingBag className="size-3.5" />}
            />
            <StudioMaterial
              label="角色"
              refs={actor}
              disabled={disabled}
              userId={userId}
              scopeId={scopeId}
              icon={<UserRound className="size-3.5" />}
            />
          </>
        )}
        <div className="flex w-full min-w-0 gap-2 md:flex-1">
          <div className="flex min-w-0 flex-1 rounded-xl bg-workspace">{editor}</div>
          {submit}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" disabled={disabled} className="text-foreground">
              <Icon className="size-3.5" />
              {type}
              <ChevronDown className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent aria-label="创作类型">
            {types.map(([value, Kind]) => (
              <DropdownMenuItem key={value} onSelect={() => onType(value)}>
                <Kind className="size-3.5" />
                {value}
                {type === value && <Check className="ml-auto size-3.5" />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <Button variant="ghost" size="sm" disabled={disabled} onClick={onSources}>
          <Paperclip className="size-3.5" />
          {hasSources ? '已添加参考内容' : '参考内容'}
        </Button>
        {agent && (
          <Button size="sm" variant="ghost" onClick={onProject} disabled={disabled}>
            <WandSparkles className="size-3.5" />
            技能
          </Button>
        )}
        {params}
        {agent && (
          <Button
            size="icon"
            variant="ghost"
            aria-label="项目设置"
            onClick={onProject}
            disabled={disabled}
          >
            <Settings2 className="size-3.5" />
          </Button>
        )}
      </div>
    </>
  )
}
