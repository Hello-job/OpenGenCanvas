// Local brand assets with provenance in docs/licenses/model-icons-manifest.json.
const nanoBananaName = /^nano[\s-]?banana\b/i
const families = [
  ['deepseek', /deepseek|深度求索/i],
  ['claude', /claude|anthropic/i],
  ['nanobanana', /nano[\s-]?banana|\bgemini-(?:2\.5-flash|3-pro|3\.1-flash(?:-lite)?)-image\b/i],
  ['gemini', /gemini/i, 'png'],
  ['qwen', /qwen|通义千问|千问/i, 'png'],
  ['zai', /\bglm|chatglm|zhipu|智谱|\bz\.ai\b/i],
  ['kimi', /kimi|moonshot|月之暗面/i, 'png'],
  ['hailuo', /hailuo|海螺/i, 'png'],
  ['minimax', /minimax|\bspeech-2/i, 'png'],
  ['grok', /grok|\bxai\b|\bx\.ai\b/i, 'png'],
  ['seed', /seedream|seedance/i, 'png'],
  ['doubao', /doubao|豆包/i, 'png'],
  ['jimeng', /jimeng|即梦/i, 'png'],
  ['bytedance', /bytedance/i],
  ['flux', /flux|black[\s-]?forest/i],
  ['kling', /kling|可灵/i, 'png'],
  ['sora', /sora/i],
  ['google', /veo|imagen|google/i],
  ['vidu', /vidu/i],
  ['midjourney', /midjourney/i, 'png'],
  ['hunyuan', /hunyuan|hy-image|混元/i],
  ['microsoft', /mai-image|microsoft/i],
  ['wan', /\bwan(?=\d|\b)|通义万相|万相/i, 'png'],
  ['alibaba', /z-image|alibaba/i],
  ['happyhorse', /happyhorse/i, 'png'],
  ['pixverse', /pixverse/i],
  ['skywork', /skyreels|skywork/i, 'png'],
  ['suno', /suno/i, 'png'],
  ['elevenlabs', /eleven[\s-]?labs/i],
  ['krea', /\bkrea\b/i, 'png'],
  ['runway', /\brunway\b/i, 'png'],
  ['xiaomimimo', /mimo|xiaomi|小米/i, 'png'],
  ['stepfun', /stepfun|\bstep-\d|阶跃/i],
  ['openai', /openai|chatgpt|\bgpt[\s-]|\bo[134](?:\b|-)/i],
] as const

export const modelIconKeys = families.map(([key]) => key)

export type ModelIconIdentity = {
  icon?: string
  upstreamModel?: string
  name?: string
  kind?: string
}

function resolveModelIcon(model: ModelIconIdentity) {
  // Older media catalogues identify Nano Banana only as its parent Gemini family.
  const reportedFamily =
    model.icon === 'gemini' &&
    model.kind === 'image' &&
    nanoBananaName.test(model.name?.trim() ?? '')
      ? 'nanobanana'
      : model.icon
  // The server's reviewed family key takes precedence over editable display names.
  for (const value of [reportedFamily, model.upstreamModel, model.name]) {
    if (!value) continue
    const identity = value.trim().toLowerCase()
    const family =
      families.find(([key]) => key === identity) ??
      families.find(([, pattern]) => pattern.test(identity))
    if (family) return family
  }
  return undefined
}

export function modelIconFamily(model: ModelIconIdentity) {
  return resolveModelIcon(model)?.[0]
}

export function modelIconSource(model: ModelIconIdentity) {
  const family = resolveModelIcon(model)
  if (!family) return undefined
  const [name, , extension = 'svg'] = family
  return `${import.meta.env.BASE_URL}model-icons/${name}.${extension}`
}
