/** Only turn an explicit, complete trailing menu into actions. Otherwise keep the whole answer. */
export function followUpOptions(text: string) {
  const plain = { body: text, prompts: [] as string[] }
  const lines = text.trimEnd().split('\n')
  const prompts: string[] = []
  while (lines.length) {
    const line = lines.at(-1)!.trim()
    const choice = /^(?:[*-]\s*)?\d{1,2}[.)、]\s*(.+)$/u.exec(line)
    if (!choice) break
    const label = choice[1].replace(/^[*_\s]+|[*_\s]+$/gu, '')
    if (
      !label ||
      label.length > 96 ||
      prompts.includes(label) ||
      prompts.length === 4 ||
      line.includes('```')
    )
      return plain
    prompts.unshift(label)
    lines.pop()
  }
  const body = lines.join('\n')
  if (
    !prompts.length ||
    !/^(?:接下来|下一步|您|你).*可以选择[：:]\s*$/mu.test(body.trimEnd().split('\n').at(-1) ?? '')
  )
    return plain
  if ((body.match(/^ {0,3}(?:`{3,}|~{3,})/gm)?.length ?? 0) % 2) return plain
  return { body, prompts }
}
