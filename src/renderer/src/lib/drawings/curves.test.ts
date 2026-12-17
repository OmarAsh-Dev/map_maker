import { describe, expect, it } from 'vitest'
import { flattenPath, isCurved, mirrorHandle, smoothCurves, splitSegment } from './curves'
import type { LngLat, PointCurves } from './model'

describe('flattenPath', () => {
  it('returns corner-only paths unchanged', () => {
    expect(flattenPath([[0, 0], [1, 1], [2, 0]], undefined, false)).toEqual([[0, 0], [1, 1], [2, 0]])
    expect(flattenPath([[0, 0], [1, 1]], [null, null], false)).toEqual([[0, 0], [1, 1]])
  })
  it('subdivides a curved segment into steps pieces and keeps the end points exact', () => {
    const out = flattenPath([[0, 0], [1, 0]], [{ in: [0, 0], out: [0, 0.5] }, null], false, 8)
    expect(out).toHaveLength(9)
    expect(out[0]).toEqual([0, 0]); expect(out[8]).toEqual([1, 0])
    expect(out[4][1]).toBeGreaterThan(0)
  })
  it('closes a curved polygon back to its first point', () => {
    const out = flattenPath([[0, 0], [1, 0], [1, 1]], [{ in: [-0.2, 0.2], out: [0.2, -0.2] }, null, null], true, 4)
    expect(out[out.length - 1]).toEqual([0, 0])
  })
})
describe('smoothCurves', () => {
  it('gives interior points handles parallel to the neighbours, a sixth of their distance', () => {
    const curves = smoothCurves([[0, 0], [1, 0], [2, 0]], false)
    expect(curves[1]!.out[0]).toBeCloseTo(1 + 2 / 6, 6); expect(curves[1]!.in[0]).toBeCloseTo(1 - 2 / 6, 6)
  })
  it('a curve through smoothed points still passes through every point', () => {
    const pts: LngLat[] = [[0, 0], [1, 1], [2, 0], [3, 1]]
    const flat = flattenPath(pts, smoothCurves(pts, false), false)
    for (const p of pts) expect(flat).toContainEqual(p)
  })
})
describe('splitSegment', () => {
  it('inserts a point on the curve without changing its shape', () => {
    const pts: LngLat[] = [[0, 0], [1, 0]]
    const curves: PointCurves = [{ in: [0, 0], out: [0.3, 0.5] }, { in: [0.7, 0.5], out: [1, 0] }]
    const split = splitSegment(pts, curves, false, 0)
    expect(split.points).toHaveLength(3)
    const before = flattenPath(pts, curves, false, 256)
    const nearest = Math.min(...before.map(([x, y]) => Math.hypot(x - split.points[1][0], y - split.points[1][1])))
    expect(nearest).toBeLessThan(1e-3)
    const after = flattenPath(split.points, split.curves, false, 128)
    expect(after[128]).toEqual(split.points[1])
  })
  it('inserts the straight midpoint on a corner segment', () => {
    expect(splitSegment([[0, 0], [2, 0]], undefined, false, 0).points[1]).toEqual([1, 0])
  })
  it('splits the closing segment of a closed path by appending', () => {
    const split = splitSegment([[0, 0], [2, 0], [2, 2]], undefined, true, 2)
    expect(split.points).toHaveLength(4)
    expect(split.curves).toHaveLength(4)
  })
})
it('mirrorHandle reflects through the point', () => {
  expect(mirrorHandle([1, 1], [1.5, 1])[0]).toBeCloseTo(0.5, 9)
})
it('isCurved is true only when some point has handles', () => {
  expect(isCurved(undefined)).toBe(false)
  expect(isCurved([null, null])).toBe(false)
  expect(isCurved([null, { in: [0, 0], out: [1, 1] }])).toBe(true)
})
