import { lngLatToWorldPx, worldPxToLngLat } from '../chunkPlan'
import type { LngLat, PointCurves } from './model'

type V = { x: number; y: number }

const toV = (p: LngLat): V => lngLatToWorldPx(p[0], p[1], 0)
const fromV = (v: V): LngLat => {
  const { lng, lat } = worldPxToLngLat(v.x, v.y, 0)
  return [lng, lat]
}
const lerp = (a: V, b: V, t: number): V => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })

export function isCurved(curves: PointCurves | undefined): boolean {
  return !!curves && curves.some((c) => c !== null)
}

/** Reflect a handle through its point, giving the opposite handle of a smooth node. */
export function mirrorHandle(point: LngLat, handle: LngLat): LngLat {
  const p = toV(point)
  const h = toV(handle)
  return fromV({ x: 2 * p.x - h.x, y: 2 * p.y - h.y })
}

/** Polyline for a path; segment i -> i+1 is a cubic bezier. A closed path ends on its first point again. */
export function flattenPath(
  points: LngLat[],
  curves: PointCurves | undefined,
  closed: boolean,
  steps = 24
): LngLat[] {
  const n = points.length
  if (n === 0) return []
  const out: LngLat[] = [[points[0][0], points[0][1]]]
  const segCount = closed ? n : n - 1
  for (let i = 0; i < segCount; i++) {
    const j = (i + 1) % n
    const end: LngLat = [points[j][0], points[j][1]]
    const outH = curves?.[i]?.out
    const inH = curves?.[j]?.in
    if (!outH && !inH) {
      out.push(end)
      continue
    }
    const p0 = toV(points[i])
    const c1 = toV(outH ?? points[i])
    const c2 = toV(inH ?? points[j])
    const p3 = toV(points[j])
    for (let s = 1; s < steps; s++) {
      const t = s / steps
      const a = lerp(p0, c1, t), b = lerp(c1, c2, t), c = lerp(c2, p3, t)
      out.push(fromV(lerp(lerp(a, b, t), lerp(b, c, t), t)))
    }
    out.push(end)
  }
  return out
}

/** Catmull-Rom handles through every point (end points use themselves as the missing neighbour). */
export function smoothCurves(points: LngLat[], closed: boolean): PointCurves {
  const n = points.length
  if (n < 2) return points.map(() => null)
  return points.map((p, i) => {
    const prev = closed ? points[(i - 1 + n) % n] : points[Math.max(i - 1, 0)]
    const next = closed ? points[(i + 1) % n] : points[Math.min(i + 1, n - 1)]
    const a = toV(prev), b = toV(next), c = toV(p)
    const dx = (b.x - a.x) / 6, dy = (b.y - a.y) / 6
    return {
      in: fromV({ x: c.x - dx, y: c.y - dy }),
      out: fromV({ x: c.x + dx, y: c.y + dy })
    }
  })
}

/** Insert a point on the segment after `afterIndex` (de Casteljau at t), keeping the shape. */
export function splitSegment(
  points: LngLat[],
  curves: PointCurves | undefined,
  _closed: boolean,
  afterIndex: number,
  t = 0.5
): { points: LngLat[]; curves: PointCurves } {
  const n = points.length
  const j = (afterIndex + 1) % n
  const insertAt = afterIndex + 1
  const base: PointCurves = points.map((_, k) => curves?.[k] ?? null)
  const pts = points.map((p): LngLat => [p[0], p[1]])
  const outH = base[afterIndex]?.out
  const inH = base[j]?.in
  const p0 = toV(points[afterIndex]), p3 = toV(points[j])
  if (!outH && !inH) {
    pts.splice(insertAt, 0, fromV(lerp(p0, p3, t)))
    base.splice(insertAt, 0, null)
    return { points: pts, curves: base }
  }
  const c1 = toV(outH ?? points[afterIndex])
  const c2 = toV(inH ?? points[j])
  const q0 = lerp(p0, c1, t), q1 = lerp(c1, c2, t), q2 = lerp(c2, p3, t)
  const r0 = lerp(q0, q1, t), r1 = lerp(q1, q2, t)
  const s = lerp(r0, r1, t)
  const prev = base[afterIndex]
  const next = base[j]
  const prevNew = { in: prev?.in ?? points[afterIndex], out: fromV(q0) }
  const nextNew = { in: fromV(q2), out: next?.out ?? points[j] }
  // when the neighbour had no handle at the far side, keep it a corner on that side
  base[afterIndex] = prev || outH ? prevNew : null
  base[j] = next || inH ? nextNew : null
  pts.splice(insertAt, 0, fromV(s))
  base.splice(insertAt, 0, { in: fromV(r0), out: fromV(r1) })
  return { points: pts, curves: base }
}
