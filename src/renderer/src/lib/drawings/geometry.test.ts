import { describe, expect, it } from 'vitest'
import type { PointCurves } from './model'
import { areaRing, circleRing, drawingBounds, haversineM, rectangleRing, rotateRing } from './geometry'
import { circleDrawing, lineDrawing, polygonDrawing, rectangleDrawing, routeDrawing } from './testFactories'

describe('circleRing', () => {
  it('makes a closed ring with the given ground radius', () => {
    const center: [number, number] = [31.2357, 30.0444]
    const ring = circleRing(center, [1000, 1000], 64)
    expect(ring).toHaveLength(65)
    expect(ring[64]).toEqual(ring[0])
    for (const p of ring) expect(Math.abs(haversineM(center, p) - 1000)).toBeLessThan(10)
  })

  it('supports different x and y radii', () => {
    const ring = circleRing([0, 0], [2000, 1000], 4)
    expect(haversineM([0, 0], ring[0])).toBeCloseTo(2000, -1)
    expect(haversineM([0, 0], ring[1])).toBeCloseTo(1000, -1)
  })
})

describe('rectangleRing', () => {
  it('makes a closed rectangle from two corners in any order', () => {
    expect(rectangleRing([[2, 1], [0, 3]])).toEqual([[0, 3], [2, 3], [2, 1], [0, 1], [0, 3]])
  })
})

describe('areaRing', () => {
  it('closes polygon rings', () => {
    expect(areaRing(polygonDrawing({ points: [[0, 0], [1, 0], [1, 1]] }))).toEqual([[0, 0], [1, 0], [1, 1], [0, 0]])
  })

  it('uses the circle ring for circles', () => {
    expect(areaRing(circleDrawing({ center: [0, 0], radiiM: [10, 10] }))).toHaveLength(65)
  })
})

describe('drawingBounds', () => {
  it('bounds a route by its path, not just its stops', () => {
    expect(drawingBounds(routeDrawing({ stops: [[0, 0], [1, 1]], path: [[0, 0], [2, -1], [1, 1]] }))).toEqual([0, -1, 2, 1])
  })
})

describe('curves and rotation', () => {
  it('rotates a rectangle ring around its center', () => {
    const ring = areaRing({ ...rectangleDrawing({ corners: [[-1, 1], [1, -1]] }), rotation: 90 })
    expect(ring[0][0]).toBeCloseTo(1, 3)
  })
  it('leaves a ring alone at zero rotation', () => {
    const d = rectangleDrawing({ corners: [[-1, 1], [1, -1]] })
    expect(areaRing({ ...d, rotation: 0 })).toEqual(areaRing(d))
    expect(rotateRing([[0, 0], [1, 0]], [0, 0], 0)).toEqual([[0, 0], [1, 0]])
  })
  it('does not close a curved polygon ring twice', () => {
    const ring = areaRing({ ...polygonDrawing({ points: [[0, 0], [1, 0], [1, 1]] }), curves: [{ in: [0, 0], out: [0.5, 0.5] }, null, null] as PointCurves })
    expect(ring).toHaveLength(50)
    expect(ring[49]).toEqual(ring[0])
  })
  it('bounds include a curve bulge', () => {
    const line = { ...lineDrawing({ points: [[0, 0], [1, 0]] }), curves: [{ in: [0, 0], out: [0.5, 1] }, null] as PointCurves }
    expect(drawingBounds(line)[3]).toBeGreaterThan(0.3)
  })
})
