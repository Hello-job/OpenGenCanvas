import { skillSeries } from '@opengencanvas/client/i18n/messages/creative-skills'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Search } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { SkillCover } from '@opengencanvas/ui/components/skills/skill-cover'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { PlatformLayout } from '@/layouts/platform-layout'
import { getCreativeSkills } from '@/pages/agent'
import type { User } from '@/lib/auth'
import { cn } from '@opengencanvas/ui/lib/utils'

const categories = [
  ['all', '全部'],
  ['featured', '精选'],
  ...skillSeries,
  ['drama', '短剧漫剧'],
  ['film', '专业影视'],
  ['animation', '动画'],
  ['ecommerce', '电商'],
] as const
export function ExplorePage({ user, scopeId }: { user: User; scopeId?: string }) {
  const [category, setCategory] = useState('all')
  const [search, setSearch] = useState('')
  const query = useQuery({
    queryKey: ['creative-skills', user.id],
    queryFn: getCreativeSkills,
    retry: false,
  })
  const list = query.data?.skills.filter(
    (s) =>
      (category === 'all' || (category === 'featured' ? s.featured : s.category === category)) &&
      s.name.includes(search.trim()),
  )
  return (
    <PlatformLayout user={user} scopeId={scopeId}>
      <main className="mx-auto w-full max-w-[1600px] space-y-5 px-4 py-8 md:px-8">
        <header className="flex items-center justify-between gap-4">
          <h1 className="font-semibold">探索</h1>
          <label className="flex items-center gap-2 rounded-full bg-field px-3">
            <Search className="size-3.5" />
            <Input
              aria-label="搜索技能"
              placeholder="搜索技能"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-36 border-0 bg-transparent"
            />
          </label>
        </header>
        <div role="group" aria-label="技能分类" className="flex gap-1 overflow-x-auto">
          {categories.map(([key, label]) => (
            <Button
              key={key}
              variant="ghost"
              aria-pressed={category === key}
              onClick={() => setCategory(key)}
              className={cn('h-9 shrink-0 rounded-full px-4', category === key && 'bg-nav-active')}
            >
              {label}
            </Button>
          ))}
        </div>
        {query.isError && (
          <>
            <FormError>{query.error.message}</FormError>
            <Button onClick={() => void query.refetch()}>重试</Button>
          </>
        )}
        {query.isPending && <span role="status">读取中…</span>}
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
          {list?.map((s) => (
            <Link
              key={s.id}
              to="/agent"
              search={{ skill: s.id }}
              aria-label={'使用技能：' + s.name}
              className="group overflow-hidden rounded-2xl bg-card hover:bg-field"
            >
              <SkillCover url={s.coverUrl} name={s.name} />
              <span className="block truncate px-3 py-3 font-medium">{s.name}</span>
            </Link>
          ))}
        </div>
        {list?.length === 0 && (
          <Search aria-label="没有匹配的技能" className="mx-auto size-8 text-muted-foreground" />
        )}
      </main>
    </PlatformLayout>
  )
}
