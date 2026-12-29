import type { components } from '@opengencanvas/contracts'
export type MediaUploadInput = components['schemas']['MediaUploadInput']
export type MediaAsset =
  | components['schemas']['ImageAsset']
  | components['schemas']['VideoAsset']
  | components['schemas']['AudioAsset']
export type MediaKind = MediaUploadInput['kind']

export type MediaLibraryItem = components['schemas']['MediaLibraryItem']
export type MediaLibraryPage = components['schemas']['MediaLibraryPage']
