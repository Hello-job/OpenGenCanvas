import { directorPolicy } from './director'
import { scriptPolicy } from './script'
import { audioPolicy } from './audio'
import { groupPolicy } from '../groups/policy'
import { storyboardPolicy } from '../storyboard/policy'
import { createNodePolicyRegistry } from './policy'
import { imagePolicy } from './image'
import { videoPolicy } from './video'
import { textPolicy } from './text'

export const nodePolicies = createNodePolicyRegistry([
  textPolicy,
  imagePolicy,
  videoPolicy,
  audioPolicy,
  directorPolicy,
  scriptPolicy,
  groupPolicy,
  storyboardPolicy,
])
