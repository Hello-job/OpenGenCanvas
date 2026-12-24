import { useContext, useEffect, useRef, useState } from 'react'
import { canvasMessages } from '@/i18n/messages/canvas'
import { billing } from '@/i18n/messages/billing'
import { useStore } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import { FormError } from '@openmera/ui/components/ui/form-error'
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
    const instruction = language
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
    prepare('中文'),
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
  return (
    <div
      data-canvas-controls
      className={
        'nodrag nopan nowheel text-sm ' +
        (text ? 'w-[350px] rounded-dialog border border-line bg-panel p-2 shadow-panel' : 'px-2')
      }
    >
      {ai && (
        <textarea
          aria-label="AI 文本要求"
          rows={2}
          className="w-full resize-y rounded-control bg-field p-2"
          placeholder="描述写作要求，可连接文本、图片或视频（取首尾帧）"
          maxLength={12000}
          value={node.data.authoring?.instruction}
          onChange={(e) => editor.commands.setAuthoring(node.id, { instruction: e.target.value })}
        />
      )}
      <div className="flex flex-wrap items-center gap-1">
        {(ai || expanded) && (
          <select
            aria-label="文本模型"
            className="h-8 max-w-40 rounded-control bg-field px-1"
            value={current ?? ''}
            onChange={(e) =>
              ai
                ? editor.commands.setAuthoring(node.id, { textModelId: e.target.value })
                : setModel(e.target.value)
            }
          >
            {!models.some((m) => m.id === current) && (
              <option value={current}>
                {catalog.isLoading ? '加载中…' : models.length ? '重新选择模型' : '无可用文本模型'}
              </option>
            )}
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        )}
        {ai && (
          <Button
            className="h-8 px-2"
            disabled={!canQuote || busy || !generation.preview || !!generation.blocker}
            onClick={() => void run()}
          >
            生成文本
          </Button>
        )}
        {value.trim() && (
          <Button className="h-8 px-2" variant="ghost" onClick={() => setExpanded(!expanded)}>
            {expanded ? '收起翻译' : '翻译'}
          </Button>
        )}
        {expanded &&
          !!value.trim() &&
          ['中文', '英文'].map((lang) => (
            <Button
              variant="ghost"
              key={lang}
              className="h-8 px-2"
              disabled={!canQuote || busy || !translation.preview || !!translation.blocker}
              onClick={() => void run(lang)}
            >
              转{lang}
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
        <TextPrice budget={translation} action={canvasMessages.textAssistant.translate} />
      )}
      {preview && (
        <>
          <div className="max-h-48 overflow-auto rounded-control bg-field p-2 whitespace-pre-wrap">
            {renderPrompt(preview.parts, refs)}
          </div>
          <Button className="h-8" onClick={() => apply(preview.parts, preview.base)}>
            {preview.ai ? '应用结果' : '应用译文'}
          </Button>
          <Button className="h-8" variant="ghost" onClick={() => setPreview(undefined)}>
            放弃
          </Button>
        </>
      )}
      {error && <FormError>{error}</FormError>}
    </div>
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
