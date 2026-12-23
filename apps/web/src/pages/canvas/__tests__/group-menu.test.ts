import { describe, expect, it, vi } from 'vitest'
import { unzipSync, strFromU8 } from 'fflate'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import { canConvertToStoryboard } from '@/pages/canvas/editor/groups/membership'
import { createGroupArchive, downloadableMembers } from '@/pages/canvas/editor/groups/download'
import { groupColors } from '@/pages/canvas/editor/groups/policy'

describe('group menu', () => {
  it('disables conversion for mixed/empty/missing membership and allows only images', () => {
    const editor = createCanvasEditor()
    editor.commands.add('image', { x: 0, y: 0 })
    editor.commands.add('video', { x: 600, y: 0 })
    const [image, video] = editor.read().nodes
    editor.commands.group([image.id, video.id])
    const group = editor.read().nodes.at(-1)!
    expect(canConvertToStoryboard(editor.read().nodes, group)).toBe(false)
    expect(() => editor.commands.convertGroup(group.id)).toThrow('图片节点')
    const imageGroup = {
      ...group,
      data: { ...group.data, group: { ...group.data.group!, members: [image.id] } },
    }
    expect(canConvertToStoryboard(editor.read().nodes, imageGroup)).toBe(true)
    expect(canConvertToStoryboard([], imageGroup)).toBe(false)
    expect(
      canConvertToStoryboard(editor.read().nodes, {
        ...imageGroup,
        data: { ...imageGroup.data, group: { ...imageGroup.data.group!, members: [] } },
      }),
    ).toBe(false)
    editor.commands.ungroup(group.id)
    expect(editor.read().nodes).toEqual([image, video])
  })
  it('saves and restores every palette color through history and serialization', () => {
    const editor = createCanvasEditor()
    editor.commands.add('image', { x: 0, y: 0 })
    editor.commands.add('image', { x: 600, y: 0 })
    editor.commands.group(editor.read().nodes.map((node) => node.id))
    const id = editor.read().selectedId!
    for (const color of groupColors) {
      const before = editor.snapshot()
      editor.commands.setGroupColor(id, color)
      const after = editor.snapshot()
      expect(after.nodes.find((node) => node.id === id)?.data.group?.color).toBe(color)
      editor.commands.undo()
      expect(editor.snapshot()).toEqual(before)
      editor.commands.load(after)
      expect(editor.snapshot()).toEqual(after)
    }
  })
  it('exports completed images and text as a ZIP, with unique safe names and propagated errors', async () => {
    const editor = createCanvasEditor()
    editor.commands.add('text', { x: 0, y: 0 })
    editor.commands.add('image', { x: 600, y: 0 })
    const [text, image] = editor.read().nodes
    const members = [
      { ...text, name: '../same', data: { ...text.data, text: '分镜文本' } },
      {
        ...image,
        name: '../same',
        data: {
          ...image.data,
          result: {
            id: crypto.randomUUID(),
            url: '/api/v1/image-assets/owned',
            contentType: 'image/png' as const,
            byteSize: 3,
            width: 1,
            height: 1,
            createdAt: '',
          },
        },
      },
    ]
    editor.commands.group([text.id, image.id])
    const group = editor.read().nodes.at(-1)!
    expect(downloadableMembers(members, group)).toEqual(members)
    const load = vi.fn<() => Promise<Uint8Array>>().mockResolvedValue(new Uint8Array([1, 2, 3]))
    const zip = await createGroupArchive(members, load)
    const files = unzipSync(new Uint8Array(await zip.arrayBuffer()))
    expect(Object.keys(files)).toEqual(['1-.._same.txt', '2-.._same.png'])
    expect(strFromU8(files['1-.._same.txt'])).toBe('分镜文本')
    expect([...files['2-.._same.png']]).toEqual([1, 2, 3])
    await expect(
      createGroupArchive(members, async () => {
        throw new Error('下载失败')
      }),
    ).rejects.toThrow('下载失败')
    await expect(createGroupArchive([], load)).rejects.toThrow('暂无可下载内容')
  })
})
