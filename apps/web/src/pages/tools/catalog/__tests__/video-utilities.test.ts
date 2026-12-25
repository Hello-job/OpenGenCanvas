import { catalogMessages as copy } from '@/i18n/messages/tool-catalog'
import { expect, it } from 'vitest'
import { readSubtitle, translationDraft, dubbingSkill } from '../video/translation'
import { parseAgentInput } from '@/pages/agent/session/submission'

const subtitle = '1\n00:00:00,400 --> 00:00:01,000\n你好'
const model = { id: crypto.randomUUID(), revision: 'v2' }
const skill = { id: dubbingSkill, revision: 'v3' }
it('passes selected targets, timing and references to a reviewable draft', () => {
  const asset = crypto.randomUUID()
  const draft = translationDraft(
    asset,
    ['英文', '越南语', '英文', 'ignore'],
    false,
    subtitle,
    model,
    skill,
  )
  expect(draft.autoSubmit).toBe(false)
  const input = parseAgentInput(draft.input)
  expect(input).toMatchObject({
    expectedRevision: 0,
    mediaOptions: { permissionMode: 'manual' },
    skillId: dubbingSkill,
    skillRevision: 'v3',
    modelId: model.id,
    modelRevision: 'v2',
  })
  expect(input.text).toContain(asset)
  expect(input.text).toContain('英文、越南语。')
  expect(input.text).not.toContain('ignore')
  expect(input.text).toContain(subtitle)
  expect(input.text).toContain('只制作字幕')
  expect(() => translationDraft(asset, [], false, '', model, skill)).toThrow(copy.failed)
  expect(() => translationDraft(asset, ['英文'], false, '', model, model)).toThrow(copy.failed)
})
it('requests transcription only without subtitles and defers voice charges', () => {
  const draft = translationDraft(crypto.randomUUID(), ['日语'], true, '', model, skill)
  expect(draft.input.text).toContain('离线转写')
  expect(draft.input.text).toContain('等我确认')
  expect(draft.autoSubmit).toBe(false)
})
it('validates subtitle files before attaching them', async () => {
  expect(await readSubtitle(new File([subtitle], 'cue.srt'))).toBe(subtitle)
  const vtt = 'WEBVTT\n\n00:01.000 --> 00:02.500\nTest'
  expect(await readSubtitle(new File([vtt], 'en.VTT'))).toBe(vtt)
  for (const file of [
    new File([subtitle], 'bad.txt'),
    new File(['missing time'], 'bad.srt'),
    new File([subtitle, 'a'.repeat(12288)], 'large.srt'),
    new File([subtitle + '\0'], 'bad.vtt'),
  ])
    await expect(readSubtitle(file)).rejects.toThrow(copy.badSub)
})
