import { getSchema } from '@tiptap/core'
import { Node } from '@tiptap/pm/model'
import { describe, expect, it } from 'vitest'
import {
  plainTextDocument,
  readMarkdownText,
  readTextClipboard,
  textEditorData,
  textExtensions,
} from '@/pages/canvas/editor/nodes/text-document'

const schema = getSchema(textExtensions)

describe('text node Markdown', () => {
  it('imports Chinese screenplay headings, inline emphasis and lists through the editor schema', () => {
    const markdown = [
      '# 《B2-07》',
      '竖屏漫剧 · 都市悬疑反转',
      '',
      '**一句话**：地下车库的夜班故事。',
      '',
      '## 人物',
      '- 沈岸 32｜夜班保安',
      '- *老赵* 56｜同班',
      '',
      '3. 检查监控',
      '4. 下班',
    ].join('\n')
    const document = Node.fromJSON(schema, readMarkdownText(markdown))
    expect(document.child(0)).toMatchObject({ attrs: { level: 1 }, textContent: '《B2-07》' })
    const { richText, text } = textEditorData(document)
    expect(text).toContain('一句话：地下车库的夜班故事。')
    expect(text).not.toContain('**')
    expect(richText?.content).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'heading', attrs: { level: 2 } }),
        expect.objectContaining({ type: 'bulletList' }),
        expect.objectContaining({ type: 'orderedList', attrs: { start: 3 } }),
      ]),
    )
    expect(readTextClipboard(richText, text)).toEqual(richText)
  })

  it('keeps unsupported Markdown content and distinguishes a literal editor paragraph', () => {
    const markdown =
      '#### 段落\n\n| 人物 |\n| --- |\n| 夜班 |\n\n**场景**：`车库` [备注](https://example.com)'
    const { richText, text } = textEditorData(Node.fromJSON(schema, readMarkdownText(markdown)))
    expect(richText?.content?.[0]?.attrs?.level).toBe(3)
    expect(text).toContain('| 夜班 |')
    expect(text).toContain('`车库` [备注](https://example.com)')
    expect(readMarkdownText('# 标题\n\n<div>原样保留</div>')).toBeUndefined()
    expect(readMarkdownText('颜色 #6FE3B0 和尺寸 2*3')).toBeUndefined()

    const literal = plainTextDocument('**原样保留**')
    expect(textEditorData(Node.fromJSON(schema, literal)).richText).toEqual(literal)
    expect(readTextClipboard(literal, '**原样保留**')).toEqual(literal)
  })
})
