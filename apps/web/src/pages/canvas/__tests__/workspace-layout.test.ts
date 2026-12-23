import { describe, expect, it } from 'vitest'
import { imageWorkspaceViewport } from '@/pages/canvas/editor/image/workspace-layout'

const node = { x: 1200, y: -500, width: 480, height: 272 }

describe('image workspace viewport', () => {
  it('keeps mobile layer actions above the left view controls', () => {
    const next = imageWorkspaceViewport({
      node,
      panelHeight: 324,
      panelWidth: 366,
      toolbarHeight: 36,
      navigation: { right: 290, bottom: 64 },
      viewport: { width: 390, height: 844 },
    })
    expect(node.y * next.zoom + next.y + node.height * next.zoom + 12 + 324).toBeLessThanOrEqual(
      700,
    )
  })
  it('centers the panel below navigation when the top toolbar is hidden on mobile', () => {
    const next = imageWorkspaceViewport({
      node,
      panelHeight: 248,
      panelWidth: 366,
      toolbarHeight: 36,
      navigation: { right: 290, bottom: 64 },
      viewport: { width: 390, height: 844 },
    })
    const center = (node.x + node.width / 2) * next.zoom + next.x
    expect(center - 366 / 2).toBeGreaterThanOrEqual(12)
    expect(center + 366 / 2).toBeLessThanOrEqual(378)
    expect(node.y * next.zoom + next.y).toBeGreaterThanOrEqual(64 + 46 + 36)
  })
  it('centers the source and restores a useful zoom independent of the old viewport', () => {
    const next = imageWorkspaceViewport({
      node,
      panelHeight: 348,
      toolbarHeight: 38,
      viewport: { width: 1280, height: 900 },
    })
    expect(next.zoom).toBe(1)
    expect((node.x + node.width / 2) * next.zoom + next.x).toBe(640)
  })
  it('keeps the top tools, source and workspace above the bottom dock in a short window', () => {
    const next = imageWorkspaceViewport({
      node,
      panelHeight: 348,
      toolbarHeight: 38,
      viewport: { width: 1280, height: 632 },
    })
    const top = node.y * next.zoom + next.y
    expect(next.zoom).toBeGreaterThan(0.3)
    expect(top - 38 - 34).toBeGreaterThanOrEqual(12)
    expect(top + node.height * next.zoom + 12 + 348).toBeLessThanOrEqual(632 - 88)
  })
  it('accounts for a wrapping toolbar and a scrollable workspace on mobile', () => {
    const next = imageWorkspaceViewport({
      node,
      panelHeight: 480,
      toolbarHeight: 104,
      viewport: { width: 390, height: 844 },
    })
    const top = node.y * next.zoom + next.y
    expect(top - 104 - 34).toBeGreaterThanOrEqual(12)
    expect(top + node.height * next.zoom + 12 + 480).toBeLessThanOrEqual(844 - 88)
    expect((node.x + node.width / 2) * next.zoom + next.x).toBe(195)
  })
  it('keeps the desktop toolbar beside the floating canvas navigation', () => {
    const next = imageWorkspaceViewport({
      node,
      panelHeight: 358,
      toolbarHeight: 38,
      toolbarWidth: 594,
      navigation: { right: 370, bottom: 72 },
      viewport: { width: 1280, height: 632 },
    })
    const center = (node.x + node.width / 2) * next.zoom + next.x
    expect(center - 594 / 2).toBeGreaterThanOrEqual(382)
  })
  it('places a wrapping mobile toolbar below navigation with room for its scrolling panel', () => {
    const next = imageWorkspaceViewport({
      node,
      panelHeight: 484,
      toolbarHeight: 104,
      toolbarWidth: 366,
      navigation: { right: 290, bottom: 64 },
      viewport: { width: 390, height: 844 },
    })
    const top = node.y * next.zoom + next.y
    expect(top - 104 - 34).toBeGreaterThanOrEqual(76)
    expect(top + node.height * next.zoom + 12 + 484).toBeLessThanOrEqual(844 - 88)
  })
})
