import { connectionsMessages } from '@/i18n/messages/connections'
import { BrandLogo } from '@opengencanvas/ui/components/brand-logo'
import { useId, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowRight, ArrowUpRight, CircleHelp, Copy, Grid2X2, RefreshCw, X } from 'lucide-react'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { MenuList } from '@opengencanvas/ui/components/ui/beui/menu-list'
import { IconButton, primaryButtonClassName } from '@opengencanvas/ui/components/ui/button'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { agentClients } from '@/pages/connections/agent-clients'
import { useAgentHandoff } from '@/pages/connections/hooks/use-agent-handoff'
import type { HandoffCanvas } from '@/pages/connections/handoff'
import { cn } from '@opengencanvas/ui/lib/utils'

function ClientIcon({
  client,
  hero = false,
}: {
  client: (typeof agentClients)[number]
  hero?: boolean
}) {
  const size = hero ? 'size-20 sm:size-24' : 'size-3.5'
  return client.icon ? (
    <img
      src={client.icon}
      alt=""
      aria-hidden="true"
      className={cn(size, 'shrink-0 object-contain')}
    />
  ) : (
    <Grid2X2 aria-hidden="true" className={cn(size, 'shrink-0 text-soft')} />
  )
}

export function AgentConnectDialog({
  open,
  onOpenChange,
  canvas,
  onSaveAndLeave,
  canSaveAndLeave = true,
  trigger,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  canvas: HandoffCanvas
  onSaveAndLeave: () => Promise<void>
  canSaveAndLeave?: boolean
  trigger?: ReactNode
}) {
  const state = useAgentHandoff(open, canvas)
  const client = agentClients.find((item) => item.id === state.clientId)!
  const { handoff, ready, busy } = state
  const descriptionId = useId()
  const localService =
    handoff && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(handoff.mcpUrl).hostname)
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      {trigger && <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>}
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[100] bg-black/70" />
        <Dialog.Content
          aria-describedby={descriptionId}
          data-canvas-controls
          className="fixed top-1/2 left-1/2 z-[101] flex max-h-[calc(100dvh-24px)] w-[min(1040px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-y-auto rounded-[var(--radius-dialog)] border border-border bg-popover text-sm shadow-panel md:h-[min(780px,calc(100dvh-32px))] md:flex-row md:overflow-hidden"
        >
          <Dialog.Close asChild>
            <IconButton
              aria-label="关闭连接弹窗"
              disabled={busy}
              className="absolute top-3 right-3 z-10 size-8 rounded-lg border border-border bg-panel"
            >
              <X />
            </IconButton>
          </Dialog.Close>
          <aside className="flex shrink-0 flex-col border-b border-line bg-canvas px-4 pt-5 pb-4 md:w-52 md:border-r md:border-b-0 md:px-4 md:pt-6 md:pb-5">
            <Dialog.Title className="pr-9 font-semibold md:mb-7 md:px-2 md:pr-0">
              在 Agent 中打开
            </Dialog.Title>
            <nav aria-label="Agent 客户端" className="mt-4 md:mt-0">
              <MenuList
                pillClassName="rounded-xl"
                className="grid grid-cols-2 gap-1 sm:grid-cols-3 md:grid-cols-1 md:gap-2"
              >
                {agentClients.map((item) => (
                  <Button
                    key={item.id}
                    variant="ghost"
                    size="sm"
                    aria-pressed={client.id === item.id}
                    disabled={busy}
                    className={cn(
                      'h-10 w-full justify-start gap-2 rounded-xl px-2 text-soft md:h-11 md:gap-3 md:px-3',
                      client.id === item.id && 'bg-contrast/8 font-medium text-foreground',
                    )}
                    onClick={() => state.selectClient(item.id)}
                  >
                    <ClientIcon client={item} />
                    {item.name}
                  </Button>
                ))}
              </MenuList>
            </nav>
            <Popover.Root>
              <Popover.Trigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className="mt-3 justify-start gap-2 px-2 text-soft md:mt-auto"
                >
                  <CircleHelp className="size-3.5" aria-hidden="true" />
                  接入帮助
                </Button>
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Content
                  side="top"
                  align="start"
                  sideOffset={8}
                  collisionPadding={12}
                  cornerRadius={24}
                  aria-label={`${client.name} 接入帮助`}
                  className="z-[110] max-h-[min(520px,calc(100dvh-32px))] w-[min(420px,calc(100vw-48px))] overflow-y-auto rounded-[var(--radius-dialog)] border border-border bg-popover p-4 text-sm shadow-panel"
                >
                  <div className="mb-3 font-medium">{client.name}</div>
                  <ol className="list-decimal space-y-2 pl-5 text-soft">
                    <li>添加 OpenGenCanvas MCP，并登录授权账号。</li>
                    <li>打开客户端，检查预填内容或粘贴提示词，再手动发送。</li>
                    <li>外部修改画布前，先保存并返回工作台。</li>
                  </ol>
                  <p className="mt-3 text-soft">
                    云端连接需要可访问的 HTTPS 地址。打开或复制不会自动发送或生成。
                  </p>
                  {handoff && (
                    <>
                      <div className="mt-4 mb-2 font-medium">{connectionsMessages.mcpAddress}</div>
                      <code className="block break-all text-soft">{handoff.mcpUrl}</code>
                      <pre className="mt-3 max-h-40 overflow-auto rounded-lg bg-black/25 p-3 text-sm break-all whitespace-pre-wrap text-soft">
                        {handoff.setup.content}
                      </pre>
                      <Button
                        variant="secondary"
                        size="sm"
                        className="mt-3 gap-2"
                        disabled={!ready || busy}
                        onClick={() => void state.copy(handoff.setup.content, '接入信息已复制')}
                      >
                        <Copy className="size-3.5" aria-hidden="true" />
                        {handoff.setup.label}
                      </Button>
                    </>
                  )}
                  <div className="mt-4 flex flex-wrap gap-4">
                    <a
                      href={client.helpUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-8 items-center gap-1 text-soft hover:text-foreground"
                    >
                      客户端文档
                      <ArrowUpRight className="size-3.5" aria-hidden="true" />
                    </a>
                    <Link
                      to="/connections"
                      className="inline-flex min-h-8 items-center text-soft hover:text-foreground"
                    >
                      管理连接
                    </Link>
                  </div>
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
          </aside>
          <section className="flex min-w-0 shrink-0 flex-col p-4 md:min-h-0 md:flex-1 md:shrink md:p-6">
            <div className="md:min-h-0 md:flex-1 md:overflow-y-auto md:overscroll-contain">
              <div
                aria-hidden="true"
                className="flex min-h-40 shrink-0 items-center justify-center gap-8 rounded-xl bg-canvas sm:min-h-56 sm:gap-12 md:min-h-64"
              >
                <BrandLogo compact alt="" className="w-20 sm:w-24" />
                <ArrowRight className="size-3.5 shrink-0 text-contrast/25 light:text-muted-foreground" />
                <ClientIcon client={client} hero />
              </div>
              <div className="mt-6">
                <h2 className="font-semibold">
                  {client.id === 'other' ? '在其他 Agent 中继续' : `在 ${client.name} 中继续`}
                </h2>
                <p id={descriptionId} className="mt-3 leading-6 text-soft">
                  {client.introduction}
                </p>
                {localService && <p className="mt-3 leading-6 text-soft">{client.localNotice}</p>}
                <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-3 gap-y-2">
                  <dt className="text-soft">画布</dt>
                  <dd className="break-words">{canvas.name}</dd>
                </dl>
                <ol className="mt-5 list-decimal space-y-4 pl-5 marker:text-soft">
                  <li className="pl-1">
                    <h3 className="font-medium">首次连接并授权</h3>
                    <p className="mt-1 leading-6 text-soft">{client.connection}</p>
                    {handoff && (
                      <div className="mt-2 flex min-w-0 items-start gap-2 rounded-lg bg-black/20 py-2 pr-1 pl-3">
                        <code className="min-w-0 flex-1 self-center break-all text-soft">
                          {handoff.mcpUrl}
                        </code>
                        <IconButton
                          aria-label={connectionsMessages.copyMcpAddress}
                          className="size-8"
                          disabled={!ready || busy}
                          onClick={() => void state.copy(handoff.mcpUrl, 'MCP 地址已复制')}
                        >
                          <Copy />
                        </IconButton>
                      </div>
                    )}
                    <p className="mt-1 leading-6 text-soft">
                      这是账号授权，之后可在聊天中切换自己的画布，无需逐张授权。
                    </p>
                  </li>
                  <li className="pl-1">
                    <h3 className="font-medium">{connectionsMessages.continueCanvas}</h3>
                    <p className="mt-1 leading-6 text-soft">{client.continuation}</p>
                  </li>
                  <li className="pl-1">
                    <h3 className="font-medium">{connectionsMessages.specifyCreativeRequest}</h3>
                    <p className="mt-1 leading-6 text-soft">
                      需要生成或修改画布时，先点击「保存并返回工作台」，释放当前页面的编辑占用，再在客户端中描述需求，例如「在这张画布生成一张产品海报」。
                    </p>
                  </li>
                </ol>
                <p className="mt-5 leading-6 text-soft">
                  复制和打开不会自动发送任务。生成使用 OpenGenCanvas
                  中配置的模型，并消耗相应额度；完成的图片和视频可回到当前画布查看。
                </p>
              </div>
            </div>
            <div className="mt-4 shrink-0">
              {state.query.isFetching && (
                <p role="status" className="mb-3 text-soft">
                  {connectionsMessages.loading}
                </p>
              )}
              {state.feedback && (
                <p role="status" className="mb-3 text-soft">
                  {state.feedback}
                </p>
              )}
              <FormError>{state.error}</FormError>
              {state.query.isError && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="mb-3 gap-2"
                  onClick={() => void state.query.refetch()}
                >
                  <RefreshCw className="size-3.5" aria-hidden="true" />
                  {connectionsMessages.retryRead}
                </Button>
              )}
              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  className="mr-auto text-soft"
                  disabled={busy || !canSaveAndLeave}
                  onClick={() => void state.run(onSaveAndLeave, '')}
                >
                  {busy ? connectionsMessages.processing : connectionsMessages.saveAndReturn}
                </Button>
                <Button
                  variant={client.id === 'other' ? 'primary' : 'secondary'}
                  size="sm"
                  className="gap-2"
                  disabled={!ready || busy}
                  onClick={() =>
                    handoff && void state.copy(handoff.prompt, connectionsMessages.promptCopied)
                  }
                >
                  <Copy className="size-3.5" aria-hidden="true" />
                  {connectionsMessages.copyPrompt}
                </Button>
                {ready &&
                  handoff?.launches.map((launch) => (
                    <a
                      key={launch.label}
                      href={busy ? undefined : launch.href}
                      target={launch.href.startsWith('https:') ? '_blank' : undefined}
                      rel="noopener noreferrer"
                      aria-disabled={busy}
                      className={cn(
                        primaryButtonClassName,
                        'min-h-8 justify-center gap-2 px-3 py-2',
                        busy && 'pointer-events-none opacity-50',
                      )}
                      onClick={() => {
                        if (launch.href.startsWith('https:'))
                          void state.copy(handoff.prompt, connectionsMessages.promptCopied)
                      }}
                    >
                      {launch.label}
                      <ArrowUpRight className="size-3.5" aria-hidden="true" />
                    </a>
                  ))}
              </div>
            </div>
          </section>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
