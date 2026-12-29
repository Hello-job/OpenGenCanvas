import type { components } from '@opengencanvas/contracts'

export type ScriptDocument = components['schemas']['CanvasScriptDocument']
export type ScriptShot = components['schemas']['CanvasScriptShot']
export type ScriptAsset = components['schemas']['CanvasScriptAsset']
export type ScriptDraftRequest = components['schemas']['CanvasScriptDraftRequest']
export type ScriptAIMode = NonNullable<ScriptDraftRequest['mode']>
