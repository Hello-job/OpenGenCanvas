import type { components } from '@opengencanvas/contracts'

export type Connection = components['schemas']['ProviderConnection']
export type ConnectionInput = components['schemas']['ConnectionInput']
export type Template = components['schemas']['ModelTemplate']
export type Published = components['schemas']['PublishedModel']
export type ModelInput = components['schemas']['PublishedModelInput']
export type Override = components['schemas']['ParameterOverride']
export type ChatConfig = components['schemas']['ChatModelConfiguration']

export type ModelAdminScope = 'media' | 'agent'

export type ConnectionPreset = components['schemas']['ModelConnectionPreset']
