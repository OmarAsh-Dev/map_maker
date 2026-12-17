import { describe, expect, it, vi } from 'vitest'
import * as geometry from '../drawings/geometry'
import { drawingBounds, haversineM } from '../drawings/geometry'
import { DEFAULT_PIN_STYLE } from '../drawings/model'
import { pinDrawing } from '../drawings/testFactories'
import { MARKER_DEFAULTS } from './model'
import { spotlightDim, spotlightRing } from './spotlight'

vi.mock('../drawings/geometry', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../drawings/geometry')>()
  return { ...actual, circleRing: vi.fn(actual.circleRing) }
})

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
    expect(geometry.circleRing).toHaveBeenCalledWith(center, [1000, 1000], 128)
  })

  it('builds a world dim polygon whose hole winds opposite to the outer ring (RFC 7946)', () => {
    const signedArea = (ring: [number, number][]) => {
      let sum = 0
      for (let i = 0; i < ring.length - 1; i++) {
        sum += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1]
      }
      return sum / 2
    }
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
    expect(signedArea(dim.coordinates[0] as [number, number][])).toBeGreaterThan(0) // outer CCW
    expect(signedArea(dim.coordinates[1] as [number, number][])).toBeLessThan(0) // hole CW
    expect(dim.coordinates[1]).toEqual([...spotlightRing(center, 1000)].reverse())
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
