import {
  Agent,
  type AgentMessage,
  type AgentToolResult,
  type StreamFn,
} from '@earendil-works/pi-agent-core'
import { validateToolArguments, type Model, type AssistantMessage } from '@earendil-works/pi-ai'
import { stream, type OpenAICompletionsOptions } from '@earendil-works/pi-ai/api/openai-completions'
import type { components } from '@opengencanvas/contracts'
import type { TSchema } from 'typebox'
import { managedContext } from './compaction.ts'
import { toolDiagnostics } from './tool-diagnostics.ts'

type ChatConfig = components['schemas']['ChatModelConfiguration']
export interface Start {
  type: 'start'
  contextManagement?: boolean
  codeAcceptance?: boolean
  modelId: string
  config: ChatConfig
  maxTokens: number
  systemPrompt: string
  messages: AgentMessage[]
  tools: { name: string; label: string; description: string; parameters: TSchema }[]
}
export type RPC = (request: Record<string, unknown>) => Promise<unknown>

export function buildModel(start: Start): Model<'openai-completions'> {
  const config = start.config
  const deepseek = config.compatibilityProfile === 'deepseek-chat-v1'
  return {
    id: start.modelId,
    name: start.modelId,
    api: 'openai-completions',
    provider: 'opengencanvas',
    // Only the injected RPC fetch can dispatch. Credentials and actual URL stay in Go.
    baseUrl: 'https://runtime.invalid/v1',
    input: config.supportsImages ? ['text', 'image'] : ['text'],
    reasoning: deepseek || config.allowedReasoningEfforts.length > 0,
    thinkingLevelMap: { off: null },
    contextWindow: config.contextWindow!,
    maxTokens: start.maxTokens,
    // Pi needs numeric rates. These placeholders are never published as real usage/cost.
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    compat: {
      supportsStore: false,
      supportsDeveloperRole: config.compatibilityProfile === 'openai-chat-v1',
      supportsReasoningEffort: true,
      supportsUsageInStreaming: config.includeUsage,
      maxTokensField: config.maxTokensField,
      thinkingFormat: deepseek ? 'deepseek' : 'openai',
      requiresReasoningContentOnAssistantMessages: deepseek,
      supportsStrictMode: false,
    },
  }
}

export async function execute(start: Start, rpc: RPC): Promise<void> {
  const messages = [...start.messages]
  // Keep Pi's transcript sequential. Only offer an adjacent proposal that also
  // passed Pi's validator. Go authorizes both against the committed checkpoint.
  const peers = new Map<string, string>()
  function pairProposals(message: AssistantMessage) {
    peers.clear()
    const calls = message.content.filter((part) => part.type === 'toolCall')
    for (const [i, call] of calls.entries()) {
      if (call.name !== 'delegate_short_drama' && call.name !== 'delegate_image_direction') continue
      const next = calls[i + 1]
      if (next?.name !== call.name) continue
      const definition = start.tools.find((tool) => tool.name === call.name)
      if (!definition) continue
      try {
        validateToolArguments(definition, next)
        peers.set(call.id, next.id)
      } catch {
        // Its own execution will record the normal tool_rejected receipt.
      }
    }
  }
  // A suspended process never invents a new user turn or repeats a model POST.
  // Complete only missing calls from the already committed assistant checkpoint.
  const lastAssistant = messages.findLastIndex((message) => message.role === 'assistant')
  if (
    lastAssistant >= 0 &&
    lastAssistant > messages.findLastIndex((message) => message.role === 'user')
  ) {
    const assistant = messages[lastAssistant]
    if (assistant.role === 'assistant' && assistant.stopReason === 'length')
      throw new Error('agent_output_limit')
    const completed = new Set(
      messages
        .slice(lastAssistant + 1)
        .filter((message) => message.role === 'toolResult')
        .map((message) => message.toolCallId),
    )
    if (assistant.role === 'assistant') {
      pairProposals(assistant)
      for (const call of assistant.content) {
        if (call.type !== 'toolCall' || completed.has(call.id)) continue
        const definition = start.tools.find((tool) => tool.name === call.name)
        if (!definition) throw new Error('agent_tool_not_allowed')
        let rejected = false
        try {
          validateToolArguments(definition, call)
        } catch {
          rejected = true
        }
        const result = (await rpc({
          type: rejected ? 'tool_rejected' : 'tool',
          ...(rejected ? { issues: toolDiagnostics(definition.parameters, call.arguments) } : {}),
          callId: call.id,
          ...(!rejected && peers.has(call.id) ? { parallelCallId: peers.get(call.id) } : {}),
          name: call.name,
          arguments: call.arguments,
        })) as AgentToolResult & { isError?: boolean }
        messages.push({
          role: 'toolResult',
          toolCallId: call.id,
          toolName: call.name,
          content: result.content,
          details: result.details,
          isError: result.isError ?? false,
          timestamp: Date.now(),
        })
      }
    }
  }
  const model = buildModel(start)
  const delegated = new Set<string>()
  const proposed = new Map<string, { name: string; arguments: unknown }>()
  let outputLimited = false
  const streamFor = (purpose: 'fetch' | 'compact_fetch') =>
    ((_model, context, options) => {
      const effort = start.config.reasoningEffort
      return stream(model, context, {
        signal: options?.signal,
        apiKey: 'server-owned',
        env: {},
        transport: 'sse',
        cacheRetention: 'none',
        maxRetries: 0,
        timeoutMs: 180_000,
        maxTokens: purpose === 'compact_fetch' ? Math.min(start.maxTokens, 4096) : start.maxTokens,
        reasoningEffort:
          effort === 'provider-default'
            ? undefined
            : (effort as OpenAICompletionsOptions['reasoningEffort']),
        fetch: async (_url, init) => {
          if (typeof init?.body !== 'string') throw new Error('invalid_request')
          const result = (await rpc({ type: purpose, body: JSON.parse(init.body) })) as
            | Response
            | { body: string }
          return result instanceof Response
            ? result
            : new Response(result.body, { headers: { 'content-type': 'text/event-stream' } })
        },
      })
    }) satisfies StreamFn
  const agent = new Agent({
    initialState: {
      model,
      systemPrompt: start.systemPrompt,
      messages,
      tools: start.tools.map((tool) => ({
        ...tool,
        execute: async (callId, args) => {
          delegated.add(callId)
          return (await rpc({
            type: 'tool',
            callId,
            ...(peers.has(callId) ? { parallelCallId: peers.get(callId) } : {}),
            name: tool.name,
            arguments: args,
          })) as AgentToolResult
        },
      })),
    },
    toolExecution: 'sequential',
    identity: { attribution: null },
    streamFn: streamFor('fetch'),
    transformContext: start.contextManagement
      ? async (current) => [
          // Pi 1.4 carries the system prompt and tool declarations in system messages.
          // The durable transcript contains user/assistant/tool messages only.
          ...current.filter((message) => message.role === 'system'),
          ...(await managedContext(
            rpc,
            model,
            streamFor('compact_fetch'),
            Buffer.byteLength(start.systemPrompt) +
              Buffer.byteLength(JSON.stringify(start.tools)) +
              start.maxTokens +
              2048,
          )),
        ]
      : undefined,
  })
  agent.subscribe(async (event) => {
    if (event.type === 'message_end' && event.message.role === 'assistant') {
      // Await the server commit before Pi can execute any proposed tool.
      await rpc({ type: 'checkpoint', body: event.message })
      if (event.message.stopReason === 'length') {
        outputLimited = true
        throw new Error('agent_output_limit')
      }
      pairProposals(event.message)
      for (const block of event.message.content) {
        if (block.type === 'toolCall') proposed.set(block.id, block)
      }
    }
    if (event.type === 'tool_execution_end' && !delegated.has(event.toolCallId)) {
      const call = proposed.get(event.toolCallId)
      if (!event.isError || !call) throw new Error('invalid_tool_result')
      const result = (await rpc({
        type: 'tool_rejected',
        callId: event.toolCallId,
        name: call.name,
        arguments: call.arguments,
        issues: toolDiagnostics(
          start.tools.find((tool) => tool.name === call.name)?.parameters,
          call.arguments,
        ),
      })) as AgentToolResult
      // Pi constructs its tool message after awaited listeners finish. Keep its
      // continuation consistent with the server's sanitized, durable receipt.
      event.result.content = result.content
      event.result.details = result.details
    }
  })
  await agent.continue()
  if (outputLimited) throw new Error('agent_output_limit')
  if (agent.state.errorMessage) throw new Error('agent_execution_failed')
  if (start.codeAcceptance) {
    // Go persists the correction allowance and owns final acceptance across process restarts.
    for (;;) {
      const result = (await rpc({ type: 'completion_check' })) as {
        complete: boolean
        feedback?: string
      }
      if (result.complete) break
      if (!result.feedback) throw new Error('invalid_completion_feedback')
      await agent.prompt(result.feedback)
      if (outputLimited) throw new Error('agent_output_limit')
      if (agent.state.errorMessage) throw new Error('agent_execution_failed')
    }
  }
}
