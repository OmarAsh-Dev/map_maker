import { describe, expect, it } from 'vitest'
import { drawingBounds, haversineM } from '../drawings/geometry'
import { DEFAULT_PIN_STYLE } from '../drawings/model'
import { pinDrawing } from '../drawings/testFactories'
import { MARKER_DEFAULTS } from './model'
import { spotlightDim, spotlightRing } from './spotlight'

describe('spotlight geometry', () => {
  it('builds a closed 129-point ring at the requested radius in metres', () => {
    const center: [number, number] = [31, 30]
    const ring = spotlightRing(center, 1000)
    expect(ring).toHaveLength(129)
    expect(ring[0]).toEqual(ring[ring.length - 1])
    expect(ring[0][0]).toBeGreaterThan(center[0])
    expect(ring[0][1]).toBeCloseTo(center[1], 9)
    for (const point of ring) {
      expect(Math.abs(haversineM(center, point) - 1000)).toBeLessThanOrEqual(1)
    }
  })

  it('builds a world dim polygon whose hole equals spotlightRing', () => {
    const center: [number, number] = [31, 30]
    const dim = spotlightDim(center, 1000)
    expect(dim.type).toBe('Polygon')
    expect(dim.coordinates).toHaveLength(2)
    expect(dim.coordinates[0]).toEqual([
      [-180, -85.0511],
      [180, -85.0511],
      [180, 85.0511],
      [-180, 85.0511],
      [-180, -85.0511],
    ])
    expect(dim.coordinates[1]).toEqual(spotlightRing(center, 1000))
  })

  it('computes drawingBounds of a spotlight from its ring, not the world dim area', () => {
    const pin = pinDrawing({
      id: 'spot',
      at: [31, 30],
      style: { ...DEFAULT_PIN_STYLE, marker: { ...MARKER_DEFAULTS.spotlight, radiusM: 1000 } },
    })
    const [west, south, east, north] = drawingBounds(pin)
    expect(west).toBeLessThan(31)
    expect(east).toBeGreaterThan(31)
    expect(south).toBeLessThan(30)
    expect(north).toBeGreaterThan(30)
    expect(west).toBeGreaterThan(30)
    expect(east).toBeLessThan(32)
  })
})
