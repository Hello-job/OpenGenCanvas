import { useContext, useEffect, useRef, useState } from 'react'
import { canvasMessages } from '@/i18n/messages/canvas'
import { billing } from '@/i18n/messages/billing'
import { useStore } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
} from '@opengencanvas/ui/components/ui/beui/select'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { Languages, WandSparkles } from 'lucide-react'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { TextInstruction } from './text-instruction'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { PersistenceContext, useCanvasEditor, useCanvasNodeWritable } from './context'
import type { CanvasNode } from '../editor/document'
import { canvasTextRequest, prepareCanvasText, translationSource } from '../editor/text-assistant'
import { promptParts, promptReferences, renderPrompt, type PromptPart } from '../editor/prompt'
import { getAgentCatalog, useAgentBudget } from '@/pages/agent'

export function TextAssistant({ node }: { node: CanvasNode }) {
  const editor = useCanvasEditor(),
    save = useContext(PersistenceContext)
  const enabled = useCanvasNodeWritable(node.id)
  const personal = useStore(editor.session, (s) => !s.scopeId?.startsWith('team:'))
  const video = node.type === 'video'
  const t = canvasMessages.videoPrompt
  const [polish, setPolish] = useState(false)
  const [expanded, setExpanded] = useState(false),
    [modelId, setModel] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<{ parts: PromptPart[]; base: string; ai: boolean }>()
  const [restore, setRestore] = useState<{
    parts: PromptPart[]
    base: string
    richText: CanvasNode['data']['richText']
  }>()
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])
  const text = node.type === 'text',
    ai = text && node.data.authoring?.instruction !== undefined
  const catalog = useQuery({
    queryKey: ['canvas-agent-text-models', save?.userId],
    queryFn: getAgentCatalog,
    enabled: personal && (ai || expanded),
    retry: false,
  })
  const current = (ai ? node.data.authoring?.textModelId : modelId) || catalog.data?.models[0]?.id
  const model = catalog.data?.models.find((m) => m.id === current)
  const inputs = useStore(
    editor.document,
    useShallow((s) => {
      const incoming = s.edges.filter((e) => e.target === node.id)
      const ids = new Set(incoming.map((e) => e.source))
      return [...s.nodes.filter((n) => ids.has(n.id) || n.id === node.id), ...incoming]
    }),
  )
  const doc = {
    nodes: inputs.filter((item) => 'data' in item),
    edges: inputs.filter((item) => 'source' in item),
  }
  const value = text ? node.data.text : node.data.prompt
  const refs = promptReferences(doc, node.id)
  const original: PromptPart[] = text ? [{ type: 'text', text: value }] : promptParts(node, refs)
  const source = translationSource(original)
  function prepare(language?: string) {
    if (!model) return
    const instruction =
      language === 'optimize'
        ? t.optimizeInstruction + source.text
        : language
          ? '翻译成' +
            language +
            '，只输出译文，逐字保留所有双中括号标记，每个标记仅出现一次。\n' +
            source.text
          : (node.data.authoring?.instruction ?? '')
    return prepareCanvasText(doc, language ? undefined : node.id, instruction, model)
  }
  const canQuote = personal && enabled && !!save?.userId && !!catalog.data?.available
  const generation = useTextQuote(save?.userId ?? '', canQuote && ai, prepare)
  // The two language names have the same length and the translation preserves reference tags.
  const translation = useTextQuote(save?.userId ?? '', canQuote && expanded && !!value.trim(), () =>
    prepare(polish ? 'optimize' : '中文'),
  )
  if (
    (text && !ai && !node.data.text.trim()) ||
    !personal ||
    !enabled ||
    node.data.imageStyle ||
    node.data.imageAnalysis ||
    node.type === 'audio'
  )
    return null
  const models = catalog.data?.models ?? []
  const signature = JSON.stringify([original, node.data.richText])
  async function run(language?: string) {
    const budget = language ? translation : generation
    if (
      !canQuote ||
      !save ||
      !model ||
      busy ||
      abort.current ||
      !budget.preview ||
      budget.blocker ||
      budget.problem
    )
      return
    setBusy(true)
    setError('')
    setPreview(undefined)
    const controller = new AbortController()
    abort.current = controller
    try {
      const result = await canvasTextRequest(
        prepare(language)!,
        { requestId: budget.requestId, budgetPreview: budget.preview },
        save.controller,
        controller.signal,
      )
      if (!controller.signal.aborted)
        setPreview({
          parts: language ? source.decode(result) : [{ type: 'text', text: result }],
          base: signature,
          ai: !language,
        })
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : '生成失败')
    } finally {
      abort.current = null
      if (!controller.signal.aborted) {
        budget.next()
        setBusy(false)
      }
    }
  }
  function apply(parts: PromptPart[], base: string, revert = false) {
    if (signature !== base) {
      setError('原文已变化，请重新生成')
      return
    }
    try {
      const result = renderPrompt(parts, refs)
      if (text)
        editor.commands.editText(node.id, {
          text: result,
          richText: revert ? restore?.richText : undefined,
        })
      else editor.commands.editPrompt(node.id, parts)
      setRestore(
        revert
          ? undefined
          : {
              parts: original,
              base: JSON.stringify([parts, undefined]),
              richText: node.data.richText,
            },
      )
      setPreview(undefined)
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : '无法应用')
    }
  }
  const panel = (
    <div
      data-canvas-controls
      className={
        'nodrag nopan nowheel text-sm ' +
        (text ? 'w-[350px] rounded-dialog border border-line bg-panel p-2 shadow-panel' : 'min-w-0')
      }
    >
      {ai && (
        <TextInstruction
          key={node.id}
          id={node.id}
          value={node.data.authoring?.instruction ?? ''}
        />
      )}
      <div className="flex flex-wrap items-center gap-1">
        {(ai || expanded) && (
          <Select
            className="max-w-40"
            value={current ?? ''}
            disabled={busy || !models.length}
            onValueChange={(value) =>
              ai ? editor.commands.setAuthoring(node.id, { textModelId: value }) : setModel(value)
            }
          >
            <SelectTrigger
              aria-label={canvasMessages.textAssistant.model}
              className="h-8 border-line bg-transparent text-soft hover:bg-accent"
            >
              <span className="truncate">
                {model?.name ??
                  (catalog.isLoading
                    ? '加载中…'
                    : models.length
                      ? '重新选择模型'
                      : '无可用文本模型')}
              </span>
            </SelectTrigger>
            <SelectContent className="w-60">
              {models.map((m) => (
                <SelectItem key={m.id} value={m.id} label={m.name}>
                  {m.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {ai && (
          <Button
            variant="brand"
            className="h-8 px-2"
            disabled={!canQuote || busy || !generation.preview || !!generation.blocker}
            onClick={() => void run()}
          >
            生成文本
          </Button>
        )}
        {video && !value.trim() && <span className="text-xs text-soft">{t.assistantEmpty}</span>}
        {!video && value.trim() && (
          <Button className="h-8 px-2" variant="ghost" onClick={() => setExpanded(!expanded)}>
            {expanded ? '收起翻译' : '翻译'}
          </Button>
        )}
        {expanded &&
          !!value.trim() &&
          (polish ? ['optimize'] : ['中文', '英文']).map((lang) => (
            <Button
              variant="ghost"
              key={lang}
              className="h-8 px-2"
              disabled={!canQuote || busy || !translation.preview || !!translation.blocker}
              onClick={() => void run(lang)}
            >
              {polish ? t.optimizeAction : '转' + lang}
            </Button>
          ))}
        {restore && (
          <Button
            className="h-8 px-2"
            variant="ghost"
            onClick={() => apply(restore.parts, restore.base, true)}
          >
            还原原文
          </Button>
        )}
        {busy && <span>生成中…</span>}
      </div>
      {(ai || expanded) && (catalog.isError || catalog.data?.available === false) && (
        <FormError>{canvasMessages.textAssistant.unavailable}</FormError>
      )}
      {canQuote && model && ai && (
        <TextPrice budget={generation} action={canvasMessages.textAssistant.generate} />
      )}
      {canQuote && model && expanded && !!value.trim() && (
        <TextPrice
          budget={translation}
          action={polish ? t.optimize : canvasMessages.textAssistant.translate}
        />
      )}
      {preview && (
        <>
          <div className="max-h-48 overflow-auto rounded-control bg-field p-2 whitespace-pre-wrap">
            {renderPrompt(preview.parts, refs)}
          </div>
          <Button className="h-8" onClick={() => apply(preview.parts, preview.base)}>
            {preview.ai ? '应用结果' : polish ? t.optimized : '应用译文'}
          </Button>
          <Button className="h-8" variant="ghost" onClick={() => setPreview(undefined)}>
            放弃
          </Button>
        </>
      )}
      {error && <FormError>{error}</FormError>}
    </div>
  )
  if (!video) return panel
  return (
    <>
      {[true, false].map((optimize) => {
        const label = optimize ? t.optimize : canvasMessages.textAssistant.translate
        return (
          <Popover.Root
            key={label}
            open={expanded && polish === optimize}
            onOpenChange={(open) => {
              if (open) {
                if (polish !== optimize) {
                  setPreview(undefined)
                  setError('')
                }
                setPolish(optimize)
                setExpanded(true)
              } else if (polish === optimize) setExpanded(false)
            }}
          >
            <Popover.Trigger asChild>
              <IconButton
                aria-label={label}
                disabled={busy && polish !== optimize}
                className="size-8 data-[state=open]:bg-accent [&_svg]:size-4"
              >
                {optimize ? <WandSparkles /> : <Languages />}
              </IconButton>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                cornerRadius="menu"
                side="top"
                align="end"
                sideOffset={6}
                collisionPadding={12}
                updatePositionStrategy="always"
                aria-label={label}
                data-canvas-controls
                className="nodrag nowheel nopan z-[1200] max-h-[min(400px,var(--radix-popover-content-available-height))] w-80 max-w-[calc(100vw-24px)] space-y-2 overflow-y-auto border border-border bg-popover p-3 text-sm shadow-panel"
                onKeyDown={(e) => e.stopPropagation()}
              >
                <strong className="font-medium">{label}</strong>
                {panel}
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        )
      })}
    </>
  )
}

function useTextQuote(
  user: string,
  enabled: boolean,
  prepare: () => ReturnType<typeof prepareCanvasText> | undefined,
) {
  let request, problem
  if (enabled) {
    try {
      request = prepare()
    } catch (e) {
      problem = e instanceof Error ? e.message : canvasMessages.textAssistant.checkInput
    }
  }
  const budget = useAgentBudget(
    user,
    !!request,
    request?.model,
    request?.text ?? '',
    request?.count ?? 0,
    [],
    undefined,
    false,
    true,
  )
  return { ...budget, problem }
}

function TextPrice({
  budget,
  action,
}: {
  budget: ReturnType<typeof useTextQuote>
  action: string
}) {
  if (budget.problem) return <span className="text-xs text-muted-foreground">{budget.problem}</span>
  if (budget.error)
    return (
      <FormError>
        {billing.quoteUnavailable}{' '}
        <button type="button" onClick={() => void budget.refresh()}>
          {billing.retryQuote}
        </button>
      </FormError>
    )
  return (
    <div className="text-xs text-muted-foreground" title={budget.label?.detail}>
      {action} · {budget.label?.summary ?? billing.quotePending}
    </div>
  )
}
