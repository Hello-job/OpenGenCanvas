import { Extension, getSchema } from '@tiptap/core'
import { MarkdownManager } from '@tiptap/markdown'
import { Node as ProseMirrorNode } from '@tiptap/pm/model'
import StarterKit from '@tiptap/starter-kit'
import type { components } from '@opengencanvas/contracts'
import type { CanvasNode } from '../document'

export type TextBlock = components['schemas']['CanvasTextBlock']
export const textColorPattern = /^#[0-9a-f]{6}$/

export const textExtensions = [
  StarterKit.configure({
    heading: { levels: [1, 2, 3] },
    blockquote: false,
    code: false,
    codeBlock: false,
    link: false,
    strike: false,
    trailingNode: false,
    underline: false,
  }),
]

export function plainTextDocument(text: string): TextBlock {
  return {
    type: 'doc',
    content: text
      .split('\n')
      .map((line) =>
        line
          ? { type: 'paragraph', content: [{ type: 'text', text: line }] }
          : { type: 'paragraph' },
      ),
  }
}

const markdownSyntax = /[*_]|^ {0,3}(?:#{1,6}(?:\s|$)|[+-]\s|\d{1,9}[.)]\s|[-=](?: *[-=])+\s*$)/m
const htmlSyntax = /<[!?]|<\/?[a-z][\w:-]*(?=\s|\/?>)/i

const literalMarkdown = [
  ...['blockquote', 'code', 'table', 'def'].map((token) =>
    Extension.create({
      name: `canvasMarkdownBlock-${token}`,
      markdownTokenName: token,
      parseMarkdown: ({ raw }) => plainTextDocument((raw ?? '').trimEnd()).content ?? [],
    }),
  ),
  ...['codespan', 'link', 'image', 'del'].map((token) =>
    Extension.create({
      name: `canvasMarkdownInline-${token}`,
      markdownTokenName: token,
      parseMarkdown: ({ raw, text }) => ({ type: 'text', text: raw ?? text ?? '' }),
    }),
  ),
  Extension.create({
    name: 'canvasMarkdownHeading',
    priority: 110,
    markdownTokenName: 'heading',
    parseMarkdown: (token, helpers) =>
      helpers.createNode(
        'heading',
        { level: Math.min(token.depth ?? 1, 3) },
        helpers.parseInline(token.tokens ?? []),
      ),
  }),
]

let schema: ReturnType<typeof getSchema> | undefined
let markdown: MarkdownManager | undefined

export function readMarkdownText(text: string): TextBlock | undefined {
  // Raw HTML follows the literal text path in both SSR and the browser.
  if (!markdownSyntax.test(text) || htmlSyntax.test(text)) return undefined
  try {
    markdown ??= new MarkdownManager({
      extensions: [...textExtensions, ...literalMarkdown],
      markedOptions: { breaks: true, gfm: true },
    })
    schema ??= getSchema(textExtensions)
    const document = ProseMirrorNode.fromJSON(schema, markdown.parse(text))
    document.check()
    let formatted = false
    document.descendants((node) => {
      formatted ||= node.marks.length > 0 || (node.isBlock && node.type.name !== 'paragraph')
    })
    return formatted ? (document.toJSON() as TextBlock) : undefined
  } catch {
    return undefined
  }
}

export function textEditorData(
  doc: ProseMirrorNode,
): Pick<CanvasNode['data'], 'text' | 'richText'> {
  const lines: string[] = []
  const blocks = (node: ProseMirrorNode, depth: number): TextBlock => {
    if (depth > 32) throw new Error('列表嵌套层级过多')
    const block: TextBlock = { type: node.type.name as TextBlock['type'] }
    if (node.isTextblock) lines.push(node.textBetween(0, node.content.size, '', '\n'))
    if (block.type === 'horizontalRule') lines.push('')
    if (node.text) block.text = node.text
    if (node.marks.length)
      block.marks = node.marks.map(({ type }) => ({
        type: type.name as NonNullable<TextBlock['marks']>[number]['type'],
      }))
    if (block.type === 'heading') block.attrs = { level: node.attrs.level }
    if (block.type === 'orderedList') {
      const { start, type } = node.attrs
      block.attrs = {
        start: Number.isInteger(start) && start >= -2147483648 && start <= 2147483647 ? start : 1,
        ...(['1', 'a', 'A', 'i', 'I'].includes(type) ? { type } : {}),
      }
    }
    if (node.childCount) {
      block.content = []
      node.forEach((child) => block.content!.push(blocks(child, depth + 1)))
    }
    return block
  }
  const richText = blocks(doc, 0)
  const text = lines.join('\n')
  return {
    text,
    richText:
      JSON.stringify(richText) === JSON.stringify(plainTextDocument(text)) &&
      !readMarkdownText(text)
        ? undefined
        : richText,
  }
}

export function readTextClipboard(richText: unknown, text: string) {
  try {
    schema ??= getSchema(textExtensions)
    const doc = ProseMirrorNode.fromJSON(schema, richText)
    doc.check()
    if (doc.type !== schema.topNodeType) return undefined
    const data = textEditorData(doc)
    return data.text === text ? data.richText : undefined
  } catch {
    return undefined
  }
}

export function textDataFits(data: Pick<CanvasNode['data'], 'text' | 'richText' | 'textColor'>) {
  if (Array.from(data.text).length > 100000 || data.text.includes('\0')) return false
  // encoding/json also escapes these characters before applying the row-data limit.
  const encoded = JSON.stringify({ ...data, prompt: '' }).replace(/[<>&\u2028\u2029]/g, '\\u0000')
  return new TextEncoder().encode(encoded).byteLength <= 128 * 1024
}
