import { Fragment } from 'react'
import {
  Camera,
  Check,
  Clapperboard,
  ContactRound,
  Film,
  Globe,
  Grid2X2,
  Grid3X3,
  Package,
  PersonStanding,
  Route,
  ScanFace,
  SlidersHorizontal,
  Theater,
  Timer,
  TimerReset,
} from 'lucide-react'
import {
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu'
import { recipeLabels, type ImageRecipeId } from '@/pages/canvas/editor/image/recipes/catalog'

const sheetIcons = {
  multi_camera_nine_grid: Grid3X3,
  character_three_view_generation: PersonStanding,
  character_design_sheet: ContactRound,
  character_face_three_view: ScanFace,
  story_pitch_four_grid: Grid2X2,
  scene_design_sheet: Theater,
  product_three_view: Package,
  cinematic_light_correction: Camera,
  blocking_storyboard: Route,
  short_storyboard: Clapperboard,
  storyboard_25_grid: Film,
  image_projection_after_3s: Timer,
  image_projection_before_5s: TimerReset,
}
export function RecipeIcon({ id }: { id: ImageRecipeId }) {
  const Icon =
    id === 'portrait'
      ? ScanFace
      : id === 'spherical_panorama'
        ? Globe
        : Object.hasOwn(sheetIcons, id)
          ? sheetIcons[id as keyof typeof sheetIcons]
          : SlidersHorizontal
  return <Icon aria-hidden className="size-3.5 shrink-0" />
}
export const sheetMenuClass =
  'w-64 max-w-[calc(100vw-24px)] max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto overscroll-contain p-1'
export function SheetOptions({
  value,
  onPick,
}: {
  value?: ImageRecipeId
  onPick: (id: ImageRecipeId) => void
}) {
  return (
    <DropdownMenuRadioGroup value={value ?? ''}>
      {(Object.keys(sheetIcons) as (keyof typeof sheetIcons)[]).map((id) => (
        <Fragment key={id}>
          {id === 'image_projection_after_3s' && <DropdownMenuSeparator />}
          <DropdownMenuRadioItem
            value={id}
            className="h-9 gap-3 px-2.5"
            onSelect={() => onPick(id)}
          >
            <RecipeIcon id={id} />
            <span className="flex-1">{recipeLabels[id]}</span>
            {value === id && <Check aria-hidden />}
          </DropdownMenuRadioItem>
        </Fragment>
      ))}
    </DropdownMenuRadioGroup>
  )
}
