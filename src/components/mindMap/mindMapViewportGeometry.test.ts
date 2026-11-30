// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { clampMindMapScroll, clientToWorld, getAnchoredMindMapScroll, worldToClient } from './mindMapCoordinateSystem'
import { derivePaddedMindMapLayout } from './mindMapViewportGeometry'
import { clampZoom, getWheelZoomDelta, getZoomPercentText } from './mindMapZoom'
import { createMiddleMousePanState, getMiddleMousePanVelocity, updateMiddleMousePanPointer } from './mindMapPan'

describe('ported mindmap geometry', () => {
  it('round trips coordinates with viewport offset, scale, stage padding and scrolling', () => {
    for (const scale of [.05, .25, 1, 4]) {
      const layout = derivePaddedMindMapLayout({ width: 2000, height: 1200 }, { width: 800, height: 600 }, scale)
      const viewport = { left: 73, top: 91, clientWidth: 800, clientHeight: 600, scrollLeft: 237, scrollTop: 541 }
      const point = { x: 423.5, y: 286.25 }
      const restored = clientToWorld(worldToClient(point, layout, viewport), layout, viewport)
      expect(restored.x).toBeCloseTo(point.x, 8)
      expect(restored.y).toBeCloseTo(point.y, 8)
    }
  })
  it('keeps a cursor anchor fixed through zoom and puts every scene edge at viewport center', () => {
    const size = { width: 800, height: 600 }, scene = { width: 9000, height: 6000 }
    for (const scale of [.05, .25, 1, 4]) {
      const layout = derivePaddedMindMapLayout(scene, size, scale)
      const viewport = { left: 100, top: 50, clientWidth: 800, clientHeight: 600, scrollLeft: 0, scrollTop: 0 }
      for (const world of [{ x: 0, y: 0 }, { x: scene.width, y: scene.height }]) {
        const client = { x: 500, y: 350 }
        const scroll = getAnchoredMindMapScroll(world, client, layout, viewport)
        expect(clampMindMapScroll(scroll, layout, size)).toEqual(scroll)
        expect(worldToClient(world, layout, { ...viewport, scrollLeft: scroll.left, scrollTop: scroll.top })).toEqual(client)
      }
    }
  })
  it('preserves fine wheel input, bounded acceleration, and scale limits', () => {
    expect(getWheelZoomDelta(-1)).toBeCloseTo(.03 / 120)
    expect(getWheelZoomDelta(120)).toBe(-.03)
    expect(getWheelZoomDelta(-1200)).toBe(.09)
    expect(getWheelZoomDelta(0)).toBe(0)
    expect(getWheelZoomDelta(NaN)).toBe(0)
    expect(getWheelZoomDelta(Infinity)).toBe(0)
    expect(clampZoom(1.00012)).toBe(1.0001)
    expect(getZoomPercentText(1.0001)).toBe('100.01%')
    expect(getZoomPercentText(1.01)).toBe('101%')
    expect(clampZoom(.001)).toBe(.05)
    expect(clampZoom(9)).toBe(4)
    const pan = createMiddleMousePanState(100, 100)
    updateMiddleMousePanPointer(pan, 108, 92)
    expect(getMiddleMousePanVelocity(pan)).toEqual({ speedX: 0, speedY: 0 })
    updateMiddleMousePanPointer(pan, 124, 76)
    expect(getMiddleMousePanVelocity(pan)).toEqual({ speedX: 1.2, speedY: -1.2 })
    updateMiddleMousePanPointer(pan, 10000, -10000)
    expect(getMiddleMousePanVelocity(pan)).toEqual({ speedX: 36, speedY: -36 })
  })
})
