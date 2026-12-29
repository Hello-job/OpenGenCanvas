import { ImagePresetIcon } from '../tool-icons'
import { X, Check } from 'lucide-react'
import { useState, type ReactElement } from 'react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { Tabs, TabsList, TabsTrigger } from '@opengencanvas/ui/components/ui/beui/tabs'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from '@/components/ui/dropdown-menu'
import { useCanvasEditor, useCanvasNodeWritable } from '@/pages/canvas/components/context'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import {
  pickRecipe,
  portraitGroups,
  presetGroups,
  recipeLabels,
  type ImageRecipe,
  type ImageRecipeId,
} from '@/pages/canvas/editor/image/recipes/catalog'
import { RecipeIcon } from './sheet-options'

function RecipePicker({
  value,
  onPick,
  trigger,
}: {
  value?: ImageRecipeId
  onPick: (id: ImageRecipeId) => void
  trigger: ReactElement
}) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent
        aria-label="预设"
        data-canvas-controls
        side="top"
        sideOffset={8}
        collisionPadding={12}
        className="max-h-[var(--radix-dropdown-menu-content-available-height)] w-[min(680px,calc(100vw-24px))] overflow-y-auto overscroll-contain p-2"
      >
        <DropdownMenuRadioGroup
          value={value ?? ''}
          className="grid grid-cols-1 gap-2 sm:grid-cols-3"
        >
          {[[presetGroups[0]], [presetGroups[1], presetGroups[2]], [presetGroups[3]]].map(
            (column, i) => (
              <div key={column[0].label} className="space-y-2">
                {column.map((group) => (
                  <section key={group.label}>
                    <h3 className="px-2 py-1 text-sm font-medium text-soft">{group.label}</h3>
                    {group.ids.map((id) => (
                      <DropdownMenuRadioItem
                        key={id}
                        value={id}
                        data-picker-column={i}
                        className="h-14 gap-2 px-2 data-[state=checked]:bg-surface-hover"
                        onSelect={() => onPick(id)}
                      >
                        <span className="grid size-9 shrink-0 place-items-center rounded-control bg-surface">
                          <RecipeIcon id={id} />
                        </span>
                        <span className="truncate">{recipeLabels[id]}</span>
                        {value === id && <Check className="ml-auto" />}
                      </DropdownMenuRadioItem>
                    ))}
                  </section>
                ))}
              </div>
            ),
          )}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
function PortraitSettings({
  recipe,
  onChange,
}: {
  recipe: ImageRecipe
  onChange: (r: ImageRecipe) => void
}) {
  return (
    <div className="grid gap-4">
      {portraitGroups.map(([key, label, choices]) => (
        <div key={key} className="flex flex-col gap-2">
          <span className="text-soft">{label}</span>
          <Tabs
            variant="segment"
            value={recipe.options?.[key] ?? pickRecipe('portrait').options?.[key]}
            onValueChange={(v) => onChange({ ...recipe, options: { ...recipe.options, [key]: v } })}
          >
            <TabsList
              aria-label={label}
              className="grid w-full grid-cols-3 gap-1 rounded-control bg-surface p-1"
            >
              {Object.entries(choices).map(([id, name]) => (
                <TabsTrigger
                  key={id}
                  value={id}
                  className="h-8 min-w-0 px-1 text-sm font-normal"
                  indicatorClassName="rounded-control bg-surface-hover"
                >
                  {name}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>
      ))}
    </div>
  )
}
export function ImageRecipeChip({ node }: { node: CanvasNode }) {
  const editor = useCanvasEditor()
  const writable = useCanvasNodeWritable(node.id)
  const [open, setOpen] = useState(false)
  const recipe = node.data.imageRecipe
  if (!recipe || recipe.id === 'custom') return null
  const name = recipeLabels[recipe.id]
  const set = (r: ImageRecipe | undefined) => editor.commands.setImageRecipe(node.id, r)
  const trigger = (
    <Button variant="ghost" size="sm" disabled={!writable} className="h-8 px-1.5 font-normal">
      {name}
    </Button>
  )
  const selectable = presetGroups.some((group) => group.ids.some((id) => id === recipe.id))
  return (
    <span
      contentEditable={false}
      data-canvas-controls
      className="group/chip mx-0.5 inline-flex max-w-full items-center rounded-control border border-line bg-surface align-middle text-sm text-foreground"
    >
      <Button
        size="icon"
        variant="ghost"
        aria-label={'移除' + name}
        disabled={!writable}
        className="relative size-8"
        onClick={() =>
          set(
            recipe.camera || recipe.output
              ? { id: 'custom', camera: recipe.camera, output: recipe.output }
              : undefined,
          )
        }
      >
        <span className="group-focus-within/chip:opacity-0 group-hover/chip:opacity-0">
          <RecipeIcon id={recipe.id} />
        </span>
        <X className="absolute size-3.5 opacity-0 group-focus-within/chip:opacity-100 group-hover/chip:opacity-100" />
      </Button>
      {recipe.id === 'portrait' ? (
        <Popover.Root open={open && writable} onOpenChange={setOpen}>
          <Popover.Trigger asChild>{trigger}</Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              aria-label={name}
              data-canvas-controls
              side="top"
              sideOffset={4}
              align="start"
              collisionPadding={12}
              className="nodrag nopan nowheel z-[140] max-h-[min(80dvh,var(--radix-popover-content-available-height))] w-[min(300px,calc(100vw-24px))] overflow-y-auto rounded-dialog border border-line bg-popover p-4 text-foreground shadow-panel"
              cornerRadius={16}
            >
              <PortraitSettings recipe={recipe} onChange={set} />
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      ) : selectable ? (
        <RecipePicker
          value={recipe.id}
          trigger={trigger}
          onPick={(id) => set(pickRecipe(id, recipe))}
        />
      ) : (
        <span className="px-1.5">{name}</span>
      )}
    </span>
  )
}
export function ImageRecipeControls({ node }: { node: CanvasNode }) {
  const editor = useCanvasEditor()
  const writable = useCanvasNodeWritable(node.id)
  const recipe = node.data.imageRecipe
  if (node.data.repaint || node.data.imageOperation) return null
  return (
    <RecipePicker
      value={recipe?.id}
      onPick={(id) => editor.commands.setImageRecipe(node.id, pickRecipe(id, recipe))}
      trigger={
        <Button
          variant="ghost"
          size="icon"
          title="预设"
          aria-label="预设"
          disabled={!writable}
          className="size-8"
        >
          <ImagePresetIcon className="size-3.5" />
        </Button>
      }
    />
  )
}
