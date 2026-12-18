import { describe, expect, it } from 'vitest'
import { ICON_NAMES, ICONS } from '../markers/icons'
import { svgPathToBeziers } from './svgPathToBeziers'

function evalCubic(
  p0: [number, number],
  outT: [number, number],
  inT: [number, number],
  p3: [number, number],
  t: number,
): [number, number] {
  const c1: [number, number] = [p0[0] + outT[0], p0[1] + outT[1]]
  const c2: [number, number] = [p3[0] + inT[0], p3[1] + inT[1]]
  const u = 1 - t
  return [
    u ** 3 * p0[0] + 3 * u ** 2 * t * c1[0] + 3 * u * t ** 2 * c2[0] + t ** 3 * p3[0],
    u ** 3 * p0[1] + 3 * u ** 2 * t * c1[1] + 3 * u * t ** 2 * c2[1] + t ** 3 * p3[1],
  ]
}

describe('svgPathToBeziers', () => {
  it('parses straight line commands (M/L/H/V/l/h/v/Z) and merges coincident Z endpoint', () => {
    const paths = svgPathToBeziers('M 2 3 H 12 v 4 L 2 7 Z')
    expect(paths).toHaveLength(1)
    expect(paths[0]).toEqual({
      vertices: [[2, 3], [12, 3], [12, 7], [2, 7]],
      inTangents: [[0, 0], [0, 0], [0, 0], [0, 0]],
      outTangents: [[0, 0], [0, 0], [0, 0], [0, 0]],
      closed: true,
    })
  })

  it('parses packed decimals, glued negative signs, and tiny dot paths', () => {
    const restaurant = svgPathToBeziers('M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7')
    expect(restaurant).toHaveLength(2)
    expect(restaurant[0].closed).toBe(true)
    expect(restaurant[0].vertices[0]).toEqual([21, 15])
    expect(restaurant[1].closed).toBe(false)
    expect(restaurant[1].vertices).toEqual([[21, 15], [21, 22]])

    const dot = svgPathToBeziers('M12 11h.01')
    expect(dot).toHaveLength(1)
    expect(dot[0].vertices).toEqual([[12, 11], [12.01, 11]])
  })

  it('converts quadratic (Q/T) and smooth cubic (S/s) Beziers into exact cubic tangents', () => {
    // Quadratic M 0 0 Q 30 60 60 0 T 120 0
    const qPaths = svgPathToBeziers('M 0 0 Q 30 60 60 0 T 120 0')
    expect(qPaths).toHaveLength(1)
    expect(qPaths[0].vertices).toEqual([[0, 0], [60, 0], [120, 0]])
    expect(qPaths[0].outTangents![0][0]).toBeCloseTo(20, 5)
    expect(qPaths[0].outTangents![0][1]).toBeCloseTo(40, 5)
    expect(qPaths[0].inTangents![1][0]).toBeCloseTo(-20, 5)
    expect(qPaths[0].inTangents![1][1]).toBeCloseTo(40, 5)
    // Reflected quadratic control at (90, -60) -> out1 = 2/3 * (30, -60) = (20, -40)
    expect(qPaths[0].outTangents![1][0]).toBeCloseTo(20, 5)
    expect(qPaths[0].outTangents![1][1]).toBeCloseTo(-40, 5)

    // Smooth cubic M 0 0 C 10 20 20 20 30 0 S 50 -20 60 0
    const cPaths = svgPathToBeziers('M 0 0 C 10 20 20 20 30 0 S 50 -20 60 0')
    expect(cPaths[0].outTangents![1]).toEqual([10, -20])
    expect(cPaths[0].inTangents![2]).toEqual([-10, -20])
  })

  it('converts elliptical arcs (A/a including packed flags) into accurate cubic Beziers', () => {
    // Circle center (12, 12), radius 10
    const circle = svgPathToBeziers('M2 12a10 10 0 1 0 20 0a10 10 0 1 0-20 0Z')
    expect(circle).toHaveLength(1)
    expect(circle[0].closed).toBe(true)
    const { vertices, inTangents, outTangents } = circle[0]
    expect(vertices.length).toBe(4)
    for (let i = 0; i < vertices.length; i++) {
      const next = (i + 1) % vertices.length
      const mid = evalCubic(vertices[i], outTangents![i], inTangents![next], vertices[next], 0.5)
      const dist = Math.hypot(mid[0] - 12, mid[1] - 12)
      expect(Math.abs(dist - 10)).toBeLessThan(0.02)
    }

    // Packed arc flags: a5 5 0 015 5 -> largeArc=0, sweep=1, dx=5, dy=5
    const packed = svgPathToBeziers('M0 0a5 5 0 015 5')
    expect(packed).toHaveLength(1)
    expect(packed[0].vertices.at(-1)![0]).toBeCloseTo(5, 4)
    expect(packed[0].vertices.at(-1)![1]).toBeCloseTo(5, 4)
  })

  it('applies scale & offset and converts every path across all 30 Lucide icons cleanly', () => {
    const scaled = svgPathToBeziers('M 0 0 L 24 12', { scale: 2, offset: [100, 200] })
    expect(scaled[0].vertices).toEqual([[100, 200], [148, 224]])

    for (const name of ICON_NAMES) {
      const icon = ICONS[name]
      for (const d of icon.svg) {
        const result = svgPathToBeziers(d, { scale: 1.5, offset: [10, 20] })
        expect(result.length, `${name}: ${d}`).toBeGreaterThan(0)
        for (const path of result) {
          expect(path.vertices.length, `${name} vertices`).toBeGreaterThanOrEqual(2)
          for (const [vx, vy] of path.vertices) {
            expect(Number.isFinite(vx), `${name} vx`).toBe(true)
            expect(Number.isFinite(vy), `${name} vy`).toBe(true)
          }
          for (const [ix, iy] of path.inTangents ?? []) {
            expect(Number.isFinite(ix)).toBe(true)
            expect(Number.isFinite(iy)).toBe(true)
          }
          for (const [ox, oy] of path.outTangents ?? []) {
            expect(Number.isFinite(ox)).toBe(true)
            expect(Number.isFinite(oy)).toBe(true)
          }
        }
      }
    }
  })

  it('throws cleanly on malformed numbers after Z instead of hanging', () => {
    expect(() => svgPathToBeziers('M 0 0 L 10 0 Z 5 5')).toThrow(/after Z|Unexpected SVG path/i)
  })
})
