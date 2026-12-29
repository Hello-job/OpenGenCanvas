import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowUpRight, Copy } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { agentClients, type AgentClientId } from '@/pages/connections/agent-clients'
import { agentSetup, mcpResource } from '@/pages/connections/handoff'
import { useAgentConnections } from '@/pages/connections/hooks/use-agent-connections'
import { catalogMessages as copy } from '@/i18n/messages/tool-catalog'

type Target = AgentClientId | 'cli'
function instructions(target: Target, url?: string) {
  if (!url) return
  try {
    if (target !== 'cli') return agentSetup(target, url)
    const origin = mcpResource(url).origin
    return {
      label: copy.copy,
      content: [
        'make install-agent-cli',
        'export PATH="$HOME/.local/bin:$PATH"',
        "export OPENGENCANVAS_URL='" + origin + "'",
        'opengencanvas-agent login',
        'opengencanvas-agent models',
      ].join('\n'),
    }
  } catch {
    return
  }
}
export function Connections() {
  const { query } = useAgentConnections()
  const [message, setMessage] = useState('')
  const [target, setTarget] = useState<Target>('cli')
  const client = agentClients.find((c) => c.id === target)
  const config = query.isSuccess ? instructions(target, query.data.mcpUrl) : undefined
  async function copyCommands() {
    if (!config) return
    try {
      await navigator.clipboard.writeText(config.content)
      setMessage(copy.copied)
    } catch {
      setMessage(copy.failedCopy)
    }
  }
  return (
    <>
      <p className="leading-6 text-soft">{copy.connectBody}</p>
      <div role="group" aria-label={copy.chooseClient} className="flex flex-wrap gap-2">
        {[{ id: 'cli' as const, name: copy.cli }, ...agentClients].map((entry) => (
          <Button
            key={entry.id}
            variant={entry.id === target ? 'primary' : 'secondary'}
            size="sm"
            aria-pressed={target === entry.id}
            onClick={() => {
              setTarget(entry.id)
              setMessage('')
            }}
          >
            {entry.name}
          </Button>
        ))}
      </div>
      <section className="space-y-3">
        <p className="leading-6 text-soft">{client?.connection ?? copy.cliHint}</p>
        {config ? (
          <pre className="overflow-x-auto rounded-2xl bg-field p-4 text-xs leading-6">
            <code>{config.content}</code>
          </pre>
        ) : query.isPending ? (
          <p role="status">{copy.working}</p>
        ) : (
          <p role="alert">{copy.missingConnection}</p>
        )}
      </section>
      <div className="flex flex-wrap items-center justify-between gap-3">
        {config ? (
          <Button variant="secondary" onClick={() => void copyCommands()}>
            <Copy className="size-4" />
            {config.label}
          </Button>
        ) : (
          <Button
            variant="secondary"
            disabled={query.isPending}
            onClick={() => void query.refetch()}
          >
            {copy.retry}
          </Button>
        )}
        <span role="status" className="text-soft">
          {message}
        </span>
        <Link
          to="/connections"
          className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-primary px-4 text-primary-foreground hover:bg-primary-hover"
        >
          {copy.manage}
          <ArrowUpRight className="size-4" />
        </Link>
      </div>
    </>
  )
}
