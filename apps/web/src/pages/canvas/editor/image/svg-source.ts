// Parse as inert XML. Only geometry and paint attributes may reach Fabric.
// External resources, event handlers, style sheets and script are never copied.
const tags = new Set(
  'svg g path rect line circle ellipse polygon polyline text tspan desc title'.split(' '),
)
const attrs = new Set(
  'xmlns version viewBox width height x y x1 y1 x2 y2 cx cy r rx ry points d fill fill-rule fill-opacity opacity stroke stroke-width stroke-dasharray stroke-linejoin stroke-linecap stroke-opacity stroke-miterlimit stroke-dashoffset transform font-family font-size font-style font-weight text-anchor dy dx style'.split(
    ' ',
  ),
)
const style =
  /^(?:fill|stroke|opacity|font|text-anchor|white-space|paint-order|vector-effect)(?:-[a-z]+)*$/
export function safeVectorSource(raw: string) {
  if (raw.length > 300000 || /<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(raw))
    throw new Error('SVG 过大或包含不支持的外部声明')
  const source = new DOMParser().parseFromString(raw, 'image/svg+xml')
  if (source.documentElement.localName !== 'svg' || source.querySelector('parsererror'))
    throw new Error('SVG 格式无效')
  const elements = Array.from(source.querySelectorAll('*'))
  if (elements.length > 1500) throw new Error('SVG 图层过多')
  for (const element of elements) {
    if (!tags.has(element.localName)) {
      if (['defs', 'metadata'].includes(element.localName)) {
        element.remove()
        continue
      }
      if (!source.documentElement.contains(element)) continue
      throw new Error('请使用基础矢量形状，不支持 ' + element.localName)
    }
    for (const attr of Array.from(element.attributes)) {
      if (!attrs.has(attr.name)) {
        element.removeAttributeNode(attr)
        continue
      }
      if (attr.name === 'xmlns' && attr.value === 'http://www.w3.org/2000/svg') continue
      if (/url\s*\(|@|\\|(?:https?|javascript|data)\s*:|\/\*/i.test(attr.value))
        throw new Error('SVG 不允许外部资源')
      if (attr.name === 'style') {
        element.setAttribute(
          'style',
          attr.value
            .split(';')
            .filter((v) => style.test(v.split(':')[0].trim()))
            .join(';'),
        )
      }
    }
  }
  return new XMLSerializer().serializeToString(source.documentElement)
}
