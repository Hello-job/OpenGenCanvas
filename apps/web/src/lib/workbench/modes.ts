export const creationModes = ['agent', 'image', 'video', 'digitalHuman', 'music', 'audio'] as const
export type CreationMode = (typeof creationModes)[number]
export function creationMode(value: unknown) {
  return creationModes.find((m) => m === value)
}
