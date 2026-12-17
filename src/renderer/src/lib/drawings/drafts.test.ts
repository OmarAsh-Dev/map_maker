import { describe, expect, it } from 'vitest'
import { addPoint, canFinish, closesPolygon, rectToCircle, rectToCorners, removeLastPoint } from './drafts'
import { haversineM } from './geometry'
import type { CurveHandles } from './model'
import type { PointDraft } from './drafts'

// 1 px = 0.0001° around (31, 30).
const unproject = ({ x, y }: { x: number; y: number }): [number, number] => [31 + x * 0.0001, 30 - y * 0.0001]

describe('point drafts', () => {
  it('adds and removes points', () => {
    let draft: PointDraft = { kind: 'line', points: [], curves: [] }
    draft = addPoint(draft, [0, 0])
    const curve: CurveHandles = { in: [0, 1], out: [2, 1] }
    draft = addPoint(draft, [1, 1], curve)
    expect(draft.curves).toEqual([null, curve])
    expect(removeLastPoint(draft).curves).toEqual([null])
    expect(draft.points).toEqual([[0, 0], [1, 1]])
    expect(removeLastPoint(draft).points).toEqual([[0, 0]])
  })

  it('needs enough points to finish', () => {
    expect(canFinish({ kind: 'line', points: [[0, 0]], curves: [null] })).toBe(false)
    expect(canFinish({ kind: 'line', points: [[0, 0], [1, 0]], curves: [null, null] })).toBe(true)
    expect(canFinish({ kind: 'route', points: [[0, 0], [1, 0]], curves: [null, null] })).toBe(true)
    expect(canFinish({ kind: 'polygon', points: [[0, 0], [1, 0]], curves: [null, null] })).toBe(false)
    expect(canFinish({ kind: 'polygon', points: [[0, 0], [1, 0], [1, 1]], curves: [null, null, null] })).toBe(true)
  })

  it('closes a polygon only near the first point and with three points', () => {
    const three = { kind: 'polygon' as const, curves: [null, null, null], points: [[0, 0], [1, 0], [1, 1]] as [number, number][] }
    expect(closesPolygon(three, { x: 105, y: 100 }, { x: 100, y: 100 })).toBe(true)
    expect(closesPolygon(three, { x: 110, y: 100 }, { x: 100, y: 100 })).toBe(false)
    expect(closesPolygon({ ...three, points: three.points.slice(0, 2) }, { x: 100, y: 100 }, { x: 100, y: 100 })).toBe(false)
  })
})

describe('shape drafts', () => {
  it('turns a screen rectangle into two corners', () => {
    expect(rectToCorners({ x: 0, y: 0, width: 100, height: 50 }, unproject)).toEqual([[31, 30], [31.01, 29.995]])
  })

  it('makes a circle with radii in metres from the rectangle half sizes', () => {
    const circle = rectToCircle({ x: 0, y: 0, width: 200, height: 200 }, unproject)
    expect(circle.center[0]).toBeCloseTo(31.01)
    expect(circle.center[1]).toBeCloseTo(29.99)
    expect(circle.radiiM[0]).toBeCloseTo(haversineM(circle.center, [31.02, circle.center[1]]), 0)
    expect(circle.radiiM[1]).toBeCloseTo(haversineM(circle.center, [circle.center[0], 30]), 0)
  })
})
