// Stored calls and receipts retain the name accepted with the run. Translate
// only for presentation, never when resubmitting a request or computing its ID.
const historicalOperations = new Map([
  [
    'canvas',
    new Map([
      ['get_state', 'ogc_read_canvas'],
      ['apply_ops', 'ogc_propose_edits'],
      ['arrange_nodes', 'ogc_arrange_canvas'],
    ]),
  ],
  [
    'generate',
    new Map([
      ['media', 'ogc_create_media'],
      ['media_batch', 'ogc_create_media_batch'],
    ]),
  ],
])

export function timelineToolName(name: string) {
  const separator = name.indexOf('_')
  if (separator <= 0) return name
  const operations = historicalOperations.get(name.slice(0, separator))
  return operations?.get(name.slice(separator + 1)) ?? name
}

export function isCanvasEdit(name: string) {
  const tool = timelineToolName(name)
  return tool === 'ogc_propose_edits' || tool === 'ogc_arrange_canvas'
}

export function isMediaCreation(name: string) {
  const tool = timelineToolName(name)
  return tool === 'ogc_create_media' || tool === 'ogc_create_media_batch'
}
