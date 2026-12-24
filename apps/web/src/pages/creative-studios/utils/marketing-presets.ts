import { studioSearch } from '@openmera/client/lib/creative-studios'
import { catalogSearch } from '@openmera/client/lib/tool-catalog'
import { marketingToolMessages as copy } from '@/i18n/messages/marketing-tools'

export type MarketingPreset = keyof typeof copy.presets
export function marketingSearch(
  search: Record<string, unknown>,
): ReturnType<typeof studioSearch> &
  ReturnType<typeof catalogSearch> & { preset?: MarketingPreset } {
  const studio = studioSearch(search)
  if (studio.project || studio.tool) return studio
  const preset = (Object.keys(copy.presets) as MarketingPreset[]).find((id) => id === search.preset)
  return preset ? { ...studio, ...catalogSearch(search), preset } : studio
}

function roleLine(hasReference: boolean) {
  return hasReference ? copy.productRole + '，' + copy.sceneRole : copy.productRole
}

export function marketingPrompt(
  preset: MarketingPreset,
  choice: string,
  brief: string,
  hasReference: boolean,
) {
  const tool = copy.presets[preset]
  return [
    roleLine(hasReference),
    copy.style + tool.style,
    tool.label + '：' + choice,
    tool.direction,
    brief.trim(),
  ]
    .filter(Boolean)
    .join('\n')
}

export function readMarketingPrompt(
  preset: MarketingPreset,
  value: string,
): { choice: string; brief: string } {
  const tool = copy.presets[preset]
  const lines = value.split('\n')
  const choice = tool.choices.find((item) => lines[2] === tool.label + '：' + item)
  const index = 3
  if (
    (lines[0] === roleLine(false) || lines[0] === roleLine(true)) &&
    lines[1] === copy.style + tool.style &&
    choice &&
    lines[index] === tool.direction
  ) {
    return { choice, brief: lines.slice(index + 1).join('\n') }
  }
  return { choice: tool.choices[0], brief: value }
}
