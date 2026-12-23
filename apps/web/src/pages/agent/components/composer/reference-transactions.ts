import { agentMessages } from '@/i18n/messages/agent'
import { Plugin, type Transaction } from '@tiptap/pm/state'
import { closeHistory } from '@tiptap/pm/history'
import {
  agentFiles,
  agentImages,
  readAgentContent,
  validAgentImageOrder,
} from '../../utils/composer'

export function referenceLimitPlugin(
  limits: {
    readonly current: { maxImages: number; maxDocuments: number; imageLimitMessage: string }
  },
  onError: (message: string) => void,
) {
  return new Plugin({
    filterTransaction(tr, state) {
      if (!tr.docChanged || tr.getMeta('preventUpdate')) return true
      const before = readAgentContent(state.doc.toJSON()).parts
      const after = readAgentContent(tr.doc.toJSON()).parts
      const images = agentImages(after)
      const oldImages = new Set(agentImages(before).map((image) => image.assetId))
      const { maxImages, maxDocuments, imageLimitMessage } = limits.current
      if (images.length > maxImages && images.some((image) => !oldImages.has(image.assetId))) {
        onError(imageLimitMessage)
        return false
      }
      const files = agentFiles(after)
      const oldFiles = new Set(agentFiles(before).map((file) => file.fileId))
      if (files.length > maxDocuments && files.some((file) => !oldFiles.has(file.fileId))) {
        onError(agentMessages.attachments.documentCount(maxDocuments))
        return false
      }
      return true
    },
  })
}

// Append the order change to the same history event as typing/deletion. Updating
// it later in a React effect would make undo restore the atoms in the wrong order.
export function referenceOrderPlugin() {
  return new Plugin({
    appendTransaction(transactions, _oldState, state) {
      if (!transactions.some((tr) => tr.docChanged)) return null
      const parts = readAgentContent(state.doc.toJSON()).parts
      const order = agentImages(parts, state.doc.attrs.imageOrder).map((image) => image.assetId)
      if (JSON.stringify(order) === JSON.stringify(state.doc.attrs.imageOrder)) return null
      return state.tr.setDocAttribute('imageOrder', order)
    },
  })
}

export function reorderAgentReferences(tr: Transaction, ids: string[]) {
  if (!validAgentImageOrder(readAgentContent(tr.doc.toJSON()).parts, ids)) return tr
  return closeHistory(tr).setDocAttribute('imageOrder', ids)
}

export function removeAgentReference(
  tr: Transaction,
  type: 'agentImage' | 'agentFile' | 'agentSkill',
  id: string,
) {
  const positions: { from: number; to: number }[] = []
  tr.doc.descendants((node, position) => {
    if (node.type.name === type && node.attrs.id === id)
      positions.push({ from: position, to: position + node.nodeSize })
  })
  closeHistory(tr)
  for (const range of positions.reverse()) tr.delete(range.from, range.to)
  return tr
}
