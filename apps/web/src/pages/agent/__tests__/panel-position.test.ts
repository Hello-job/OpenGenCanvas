import { describe, expect, it } from 'vitest'
import {
  clampPanelPosition,
  initialPanelPosition,
  resizePanelFromLeft,
} from '@/components/agent/panel-position'

describe('floating Agent viewport bounds', () => {
  it('starts above the bottom toolbar and inside a narrow viewport', () => {
    const bounds = { width: 581, height: 738, panelWidth: 480, panelHeight: 650 }
    const position = initialPanelPosition(bounds)
    expect(position.x).toBe(101)
    expect(position.y + bounds.panelHeight).toBeLessThanOrEqual(bounds.height - 86)
  })
  it('docks the canvas panel against the lower right when the toolbar has room beside it', () => {
    const bounds = { width: 1416, height: 876, panelWidth: 460, panelHeight: 680 }
    expect(initialPanelPosition(bounds, 0)).toEqual({ x: 956, y: 196 })
  })
  it('keeps the drag handle reachable after a large window shrinks', () => {
    const bounds = { width: 366, height: 620, panelWidth: 366, panelHeight: 532 }
    expect(clampPanelPosition({ x: 900, y: 700 }, bounds)).toEqual({ x: 0, y: 88 })
    expect(clampPanelPosition({ x: -30, y: -50 }, bounds)).toEqual({ x: 0, y: 0 })
  })
  it('never produces negative bounds while panel geometry is larger than the viewport', () => {
    expect(
      clampPanelPosition(
        { x: 100, y: 100 },
        { width: 100, height: 100, panelWidth: 200, panelHeight: 200 },
      ),
    ).toEqual({ x: 0, y: 0 })
  })
})

describe('resizing the floating Agent from its left edge', () => {
  it('grows or shrinks the width around the same right edge', () => {
    expect(resizePanelFromLeft(660, 900)).toEqual({ x: 240, width: 660 })
    expect(resizePanelFromLeft(400, 900)).toEqual({ x: 500, width: 400 })
  })

  it('respects the minimum, maximum and available space to the left', () => {
    expect(resizePanelFromLeft(200, 900)).toEqual({ x: 540, width: 360 })
    expect(resizePanelFromLeft(1200, 1100)).toEqual({ x: 140, width: 960 })
    expect(resizePanelFromLeft(820, 700)).toEqual({ x: 0, width: 700 })
    expect(resizePanelFromLeft(200, 336)).toEqual({ x: 0, width: 336 })
  })
})
