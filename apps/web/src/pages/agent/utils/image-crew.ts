import type { AgentMediaRequest } from '@opengencanvas/client/types/agent'

export type ImageCrewRole = NonNullable<AgentMediaRequest['crewAgentId']>
// The same order identifies the camera, director and art rigs on the canvas.
export const imageCrewRoles: readonly ImageCrewRole[] = ['cinematography', 'main', 'art_direction']
