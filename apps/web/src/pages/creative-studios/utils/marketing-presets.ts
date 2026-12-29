import { studioSearch } from '@opengencanvas/client/lib/creative-studios'
import { catalogSearch } from '@opengencanvas/client/lib/tool-catalog'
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

function roleLine(preset: MarketingPreset, hasReference: boolean) {
  const role = preset === 'commerce-drama' ? copy.actorRole : copy.sceneRole
  return hasReference ? copy.productRole + '，' + role : copy.productRole
}

type MarketingDetails = { dramaStyle?: string; sellingPoints?: string }

export function marketingPrompt(
  preset: MarketingPreset,
  choice: string,
  brief: string,
  hasReference: boolean,
  details: MarketingDetails = {},
) {
  const tool = copy.presets[preset]
  return [
    roleLine(preset, hasReference),
    copy.style + tool.style,
    tool.label + '：' + choice,
    preset === 'commerce-drama' &&
      details.dramaStyle &&
      copy.dramaStyle + '：' + details.dramaStyle,
    preset !== 'product-photography' &&
      details.sellingPoints?.trim() &&
      copy.sellingPoints + '：' + details.sellingPoints.trim(),
    tool.direction,
    brief.trim(),
  ]
    .filter(Boolean)
    .join('\n')
}

export function readMarketingPrompt(
  preset: MarketingPreset,
  value: string,
): MarketingDetails & { choice: string; brief: string } {
  const tool = copy.presets[preset]
  const lines = value.split('\n')
  const choice = tool.choices.find((item) => lines[2] === tool.label + '：' + item)
  let index = 3
  const details: MarketingDetails = {}
  if (preset === 'commerce-drama') {
    const style = copy.styles.find((item) => lines[index] === copy.dramaStyle + '：' + item)
    if (style) {
      details.dramaStyle = style
      index++
    }
  }
  const label = copy.sellingPoints + '：'
  if (preset !== 'product-photography' && lines[index]?.startsWith(label)) {
    details.sellingPoints = lines[index].slice(label.length)
    index++
  }
  if (
    (lines[0] === roleLine(preset, false) || lines[0] === roleLine(preset, true)) &&
    lines[1] === copy.style + tool.style &&
    choice &&
    lines[index] === tool.direction
  ) {
    return { choice, brief: lines.slice(index + 1).join('\n'), ...details }
  }
  return { choice: tool.choices[0], brief: value }
}
