import { directorDefinition } from './director/director-node'
import { scriptDefinition } from './script/script-node'
import { audioDefinition } from './audio/audio-node'
import { imageDefinition } from './image/definition'
import { videoDefinition } from './video/definition'
import { textDefinition } from './text-definition'
import { createNodeRegistry } from './registry'

export const nodeRegistry = createNodeRegistry([
  textDefinition,
  imageDefinition,
  videoDefinition,
  audioDefinition,
  directorDefinition,
  scriptDefinition,
])
