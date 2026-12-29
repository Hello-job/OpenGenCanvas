import { useCallback, useContext, useEffect, useRef, useState } from 'react'
import { NodeToolbar, Position, useReactFlow } from '@xyflow/react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { ErrorToast } from '@opengencanvas/ui/components/ui/toast-provider'
import { useCanvasEditor, PersistenceContext } from '@/pages/canvas/components/context'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
} from '@/components/ui/dropdown-menu'
import type { ToolWorkspaceProps } from '@/pages/canvas/components/tools/workspace-context'
import { insertRecipeDraft } from '@/pages/canvas/editor/image/recipes/draft'
import { pickRecipe, type ImageRecipeId } from '@/pages/canvas/editor/image/recipes/catalog'
import { SheetOptions, sheetMenuClass } from './sheet-options'

function PresetWorkspace({
  nodeId,
  onClose,
  onBusyChange,
  preset,
}: ToolWorkspaceProps & { preset?: ImageRecipeId }) {
  const editor = useCanvasEditor(),
    save = useContext(PersistenceContext),
    flow = useReactFlow()
  const [source] = useState(() => editor.read().nodes.find((n) => n.id === nodeId)?.data.result)
  const [choice, setChoice] = useState(preset)
  const [error, setError] = useState('')
  const inserted = useRef<string>(undefined),
    working = useRef(false)
  const apply = useCallback(
    async (id: ImageRecipeId) => {
      if (working.current) return
      working.current = true
      onBusyChange?.(true)
      setError('')
      try {
        if (!source || !save) throw new Error('图片或画布保存服务不可用')
        if (!inserted.current) {
          await save.controller.beforeOperation()
          inserted.current = insertRecipeDraft(editor, nodeId, source.id, pickRecipe(id))
          editor.commands.select(nodeId)
        }
        await save.controller.flush()
        onBusyChange?.(false)
        onClose()
        editor.commands.select(inserted.current)
        await flow.fitView({
          nodes: [{ id: inserted.current }],
          maxZoom: Math.min(0.8, flow.getZoom()),
          duration: 0,
        })
      } catch (cause) {
        await save?.controller.rejectExternalWrite(cause)
        setError(cause instanceof Error ? cause.message : '保存失败')
      } finally {
        working.current = false
        onBusyChange?.(false)
      }
    },
    [editor, flow, nodeId, onBusyChange, onClose, save, source],
  )
  const started = useRef(false)
  useEffect(() => {
    if (choice && !started.current) {
      started.current = true
      void apply(choice)
    }
  }, [choice, apply])
  if (error)
    return (
      <ErrorToast
        message={error}
        onDismiss={onClose}
        action={{ label: '重试保存', onClick: () => choice && void apply(choice) }}
      />
    )
  if (choice) return null
  return (
    <NodeToolbar nodeId={nodeId} isVisible position={Position.Top} offset={36}>
      <DropdownMenu
        modal={false}
        defaultOpen
        onOpenChange={(isOpen) => {
          if (!isOpen && !started.current && !working.current && !choice) onClose()
        }}
      >
        <DropdownMenuTrigger asChild>
          <Button variant="secondary" size="sm">
            九宫格
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          data-canvas-controls
          aria-label="九宫格"
          className={sheetMenuClass}
          onCloseAutoFocus={(e) => e.preventDefault()}
        >
          <SheetOptions
            onPick={(id) => {
              started.current = true
              setChoice(id)
              void apply(id)
            }}
          />
        </DropdownMenuContent>
      </DropdownMenu>
    </NodeToolbar>
  )
}
export const SheetsWorkspace = (props: ToolWorkspaceProps) => (
  <PresetWorkspace {...props} preset={props.options?.preset} />
)
export const PortraitWorkspace = (props: ToolWorkspaceProps) => (
  <PresetWorkspace {...props} preset="portrait" />
)
