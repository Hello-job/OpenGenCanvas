import { useState } from 'react'
import { MarketingPresetForm } from './components/marketing-preset-form'
import type { MarketingPreset } from './utils/marketing-presets'
import { Link, useNavigate } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Clapperboard, ShoppingBag } from 'lucide-react'
import { PlatformLayout } from '@/layouts/platform-layout'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import type { ImageAsset } from '@opengencanvas/client/types/image-generation'
import type { MediaAsset } from '@/types/media'
import { getAgentSessions, agentSessionTitle } from '@/pages/agent'
import { listScopes } from '@opengencanvas/client/services/api/teams'
import { productTools, type ProductTool } from '@opengencanvas/client/lib/product-set/tools'
import { studioSkills } from '@opengencanvas/client/lib/creative-studios'
import { listStudioProjects, loadCanvas } from '@/pages/canvas/services/canvases'
import { StudioProjectForm } from './studio-project-form'
import { ImageGeneratorPage } from '@/pages/tools/image-generator'
import type { User } from '@/lib/auth'

function isImageAsset(asset: MediaAsset | undefined): asset is ImageAsset {
  return asset?.contentType.startsWith('image/') === true
}

export function CreativeStudioPage({
  studio,
  user,
  scopeId: selectedScope,
  project,
  tool,
  preset,
}: {
  studio: 'marketing' | 'drama'
  user: User
  scopeId?: string
  project?: string
  tool?: ProductTool
  preset?: MarketingPreset
}) {
  const [busy, setBusy] = useState(false)
  const scopeId = selectedScope ?? 'personal:' + user.id
  const navigate = useNavigate()
  const client = useQueryClient()
  const path = studio === 'drama' ? '/drama-studio' : '/marketing-studio'
  const scopes = useQuery({
    queryKey: ['teams', user.id, 'scopes'],
    queryFn: ({ signal }) => listScopes(signal),
    retry: false,
  })
  const scope = scopes.data?.scopes.find((s) => s.id === scopeId)
  const recent = useQuery({
    queryKey: ['studio-projects', user.id, scopeId, studio],
    queryFn: ({ signal }) => listStudioProjects(scopeId, studio, signal),
    enabled: !!scope && !project && !preset,
    retry: false,
  })
  const doc = useQuery({
    queryKey: ['studio-project', user.id, scopeId, project],
    queryFn: ({ signal }) => loadCanvas(project!, signal),
    enabled: !!scope && !!project,
    retry: false,
    staleTime: 0,
  })
  const row = doc.data?.canvas
  const matches =
    row?.scopeId === scopeId && (row.studioKind === studio || row.studioKind === 'commerce-drama')
  const source = doc.data?.nodes.find((n) => n.id === row?.id && n.type === 'image')?.result
  const product = isImageAsset(source) ? source : undefined
  const briefNode = doc.data?.nodes.find((n) => n.id === row?.studioBriefNodeId)
  const brief = briefNode?.data.script?.brief ?? briefNode?.data.text ?? ''
  const sessions = useQuery({
    queryKey: ['studio-project-sessions', user.id, project],
    queryFn: () => getAgentSessions('', project),
    enabled: !!project && matches && !tool && scopeId === 'personal:' + user.id,
    retry: false,
  })
  const projectRoute = { scopeId: selectedScope, project }
  const err =
    scopes.error?.message ||
    (scopes.isSuccess && !scope ? '空间不存在或无权访问' : '') ||
    doc.error?.message ||
    (project && doc.isSuccess && !matches ? '此项目不属于当前工作室或空间' : '')
  if (!err && project && matches && tool && studio === 'marketing') {
    return (
      <ImageGeneratorPage
        key={project + tool}
        user={user}
        scopeId={scopeId}
        initialTemplate={tool}
        studioProject={{ id: project, asset: product, brief }}
      />
    )
  }
  const recentProjects = (
    <section className="mx-auto grid w-full gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="mr-auto font-semibold">
          {studio === 'drama' ? '我的短剧' : '我的营销项目'}
        </h2>
        {studio === 'marketing' && (
          <>
            <Link
              className="inline-flex min-h-8 items-center text-soft hover:text-foreground"
              to="/tools/image-generator"
              search={{ scopeId }}
            >
              图片作品
            </Link>
            <Link
              className="inline-flex min-h-8 items-center text-soft hover:text-foreground"
              to="/tools/video-generator"
              search={{ scopeId }}
            >
              视频作品
            </Link>
          </>
        )}
      </div>
      {recent.isError && (
        <div>
          <FormError>{recent.error.message}</FormError>
          <Button variant="ghost" onClick={() => void recent.refetch()}>
            重新读取
          </Button>
        </div>
      )}
      {recent.isPending && <span role="status">读取中…</span>}
      {recent.isSuccess && !recent.data.canvases.length && (
        <span className="text-sm text-soft">暂无项目</span>
      )}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {recent.data?.canvases
          .filter((c) => c.studioKind === studio || c.studioKind === 'commerce-drama')
          .map((c) => (
            <Link
              key={c.id}
              to={path}
              search={{ scopeId: selectedScope, project: c.id }}
              className="flex min-h-14 items-center gap-3 rounded-2xl bg-card px-4 hover:bg-field"
            >
              <Clapperboard className="size-3.5 shrink-0" />
              <span className="truncate">{c.name}</span>
            </Link>
          ))}
      </div>
    </section>
  )
  return (
    <PlatformLayout user={user} scopeId={scopeId} scopeDisabled={busy}>
      <main
        className={`mx-auto grid w-full max-w-[1500px] min-w-0 gap-8 px-4 pb-12 md:px-10 ${project || preset ? 'pt-8' : studio === 'marketing' ? 'pt-10 md:pt-[114px]' : 'pt-12 md:pt-[122px]'}`}
      >
        {err ? (
          <div>
            <FormError>{err}</FormError>
            <Button
              variant="ghost"
              onClick={() => {
                void scopes.refetch()
                if (project && scope) void doc.refetch()
              }}
            >
              重新读取
            </Button>
            <Link to={path} search={{ scopeId: selectedScope }}>
              返回工作室
            </Link>
          </div>
        ) : !scope || (project && !row) ? (
          <div role="status">读取中…</div>
        ) : project && matches && row?.studioKind ? (
          <>
            <Link
              to={path}
              search={{ scopeId: selectedScope }}
              className="flex min-h-8 items-center gap-2 text-soft"
            >
              <ArrowLeft className="size-3.5" />
              返回工作室
            </Link>
            <section className="flex flex-wrap items-center gap-4 rounded-[20px] bg-card p-5">
              {product && (
                <img
                  src={product.url}
                  alt="项目商品"
                  className="size-24 rounded-2xl object-cover"
                />
              )}
              <div className="min-w-0 flex-1">
                <h1 className="font-semibold">{row.name}</h1>
                {brief && (
                  <p className="mt-2 line-clamp-3 whitespace-pre-line text-soft">{brief}</p>
                )}
              </div>
            </section>
            <div className="flex flex-wrap gap-3">
              <Link
                className="inline-flex min-h-9 items-center rounded-full bg-primary px-4 text-primary-foreground hover:opacity-90"
                to="/canvas/$canvasId"
                params={{ canvasId: row.id }}
                search={{
                  fromStudio: studio,
                  node: row.studioBriefNodeId,
                  studioSkill: scopeId.startsWith('personal:')
                    ? studioSkills[row.studioKind]
                    : undefined,
                }}
              >
                {scopeId.startsWith('personal:') ? '进入创作画布与 Agent' : '进入创作画布'}
              </Link>
              {row.studioKind === 'commerce-drama' && (
                <Link
                  className="inline-flex min-h-9 items-center rounded-full bg-field px-4 hover:bg-card"
                  to={studio === 'drama' ? '/marketing-studio' : '/drama-studio'}
                  search={projectRoute}
                >
                  {studio === 'drama' ? '在营销工作室打开' : '在短剧工作室打开'}
                </Link>
              )}
            </div>
            {sessions.isError && (
              <div>
                <FormError>{sessions.error.message}</FormError>
                <Button variant="ghost" onClick={() => void sessions.refetch()}>
                  重新读取项目对话
                </Button>
              </div>
            )}
            {sessions.data?.sessions.length ? (
              <section className="grid gap-2">
                <h2>项目对话</h2>
                {sessions.data.sessions.map((session) => (
                  <Link
                    key={session.id}
                    className="min-h-8 rounded-lg px-2 py-1 hover:bg-field"
                    to="/canvas/$canvasId"
                    params={{ canvasId: row.id }}
                    search={{ agentSession: session.id, fromStudio: studio }}
                  >
                    {agentSessionTitle(session.title) || '项目对话'}
                  </Link>
                ))}
              </section>
            ) : null}
            {studio === 'marketing' && (
              <>
                <section className="grid gap-3 sm:grid-cols-2 md:grid-cols-3">
                  {productTools.map((t) => (
                    <Link
                      key={t.id}
                      to="/marketing-studio"
                      search={{ ...projectRoute, tool: t.id }}
                      className="flex min-h-14 items-center gap-3 rounded-2xl bg-card p-4 hover:bg-field"
                    >
                      <ShoppingBag className="size-3.5" />
                      {t.name}
                    </Link>
                  ))}
                </section>
              </>
            )}
          </>
        ) : studio === 'marketing' && preset ? (
          <MarketingPresetForm
            key={preset + scopeId}
            preset={preset}
            userId={user.id}
            scopeId={scopeId}
            writable={scope.permissions.write && scope.resourcesAvailable}
            onBusy={setBusy}
          />
        ) : (
          <>
            <StudioProjectForm
              studio={studio}
              userId={user.id}
              scopeId={scopeId}
              writable={scope.permissions.write && scope.resourcesAvailable}
              key={scopeId + studio}
              recent={recentProjects}
              onOpen={async (row, targetTool, canvas) => {
                await Promise.all([
                  client.invalidateQueries({ queryKey: ['studio-projects', user.id, scopeId] }),
                  client.invalidateQueries({ queryKey: ['canvases', user.id, scopeId] }),
                ])
                if (canvas && row.studioKind) {
                  await navigate({
                    to: '/canvas/$canvasId',
                    params: { canvasId: row.id },
                    search: {
                      fromStudio: studio,
                      node: row.studioBriefNodeId,
                      studioSkill: scopeId.startsWith('personal:')
                        ? studioSkills[row.studioKind]
                        : undefined,
                    },
                  })
                } else {
                  await navigate({
                    to: path,
                    search: { scopeId: selectedScope, project: row.id, tool: targetTool },
                  })
                }
              }}
            />
          </>
        )}
      </main>
    </PlatformLayout>
  )
}
