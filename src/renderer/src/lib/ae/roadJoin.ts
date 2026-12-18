export type Pt = [number, number]
export type Seg = [Pt, Pt]

const INSIDE = 0
const LEFT = 1
const RIGHT = 2
const BOTTOM = 4
const TOP = 8

function outCode(x: number, y: number, minX: number, minY: number, maxX: number, maxY: number): number {
  let code = INSIDE
  if (x < minX) code |= LEFT
  else if (x > maxX) code |= RIGHT
  if (y < minY) code |= TOP
  else if (y > maxY) code |= BOTTOM
  return code
}

function clipSingleSegment(
  a: Pt,
  b: Pt,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): Seg | null {
  let x0 = a[0]
  let y0 = a[1]
  let x1 = b[0]
  let y1 = b[1]
  let c0 = outCode(x0, y0, minX, minY, maxX, maxY)
  let c1 = outCode(x1, y1, minX, minY, maxX, maxY)

  for (let iter = 0; iter < 16; iter++) {
    if ((c0 | c1) === 0) return [[x0, y0], [x1, y1]]
    if ((c0 & c1) !== 0) return null
    const out = c0 !== 0 ? c0 : c1
    let x = 0
    let y = 0
    if (out & BOTTOM) {
      x = x0 + ((x1 - x0) * (maxY - y0)) / (y1 - y0)
      y = maxY
    } else if (out & TOP) {
      x = x0 + ((x1 - x0) * (minY - y0)) / (y1 - y0)
      y = minY
    } else if (out & RIGHT) {
      y = y0 + ((y1 - y0) * (maxX - x0)) / (x1 - x0)
      x = maxX
    } else {
      y = y0 + ((y1 - y0) * (minX - x0)) / (x1 - x0)
      x = minX
    }
    if (out === c0) {
      x0 = x
      y0 = y
      c0 = outCode(x0, y0, minX, minY, maxX, maxY)
    } else {
      x1 = x
      y1 = y
      c1 = outCode(x1, y1, minX, minY, maxX, maxY)
    }
  }
  return null
}

export function clipSegmentsToComp(
  lines: Pt[][],
  width: number,
  height: number,
  marginPx = 2,
): Seg[] {
  const minX = -marginPx
  const minY = -marginPx
  const maxX = width + marginPx
  const maxY = height + marginPx
  const out: Seg[] = []
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      const clipped = clipSingleSegment(line[i - 1], line[i], minX, minY, maxX, maxY)
      if (clipped) out.push(clipped)
    }
  }
  return out
}

function quant(v: number, snapPx: number): number {
  return Math.round(v / snapPx)
}

function snapKey(p: Pt, snapPx: number): string {
  return `${quant(p[0], snapPx)},${quant(p[1], snapPx)}`
}

export function dedupeSegments(segments: Seg[], snapPx = 0.25): Seg[] {
  const seen = new Set<string>()
  const out: Seg[] = []
  for (const [a, b] of segments) {
    const ka = snapKey(a, snapPx)
    const kb = snapKey(b, snapPx)
    if (ka === kb) continue
    const key = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push([
      [quant(a[0], snapPx) * snapPx, quant(a[1], snapPx) * snapPx],
      [quant(b[0], snapPx) * snapPx, quant(b[1], snapPx) * snapPx],
    ])
  }
  return out
}

function unitVec(from: Pt, to: Pt): Pt {
  const dx = to[0] - from[0]
  const dy = to[1] - from[1]
  const len = Math.hypot(dx, dy)
  return len === 0 ? [0, 0] : [dx / len, dy / len]
}

function polylineLength(pts: Pt[]): number {
  let total = 0
  for (let i = 1; i < pts.length; i++) {
    total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
  }
  return total
}

export function chainSegments(segments: Seg[], snapPx = 0.25, minLengthPx = 1): Pt[][] {
  if (segments.length === 0) return []
  const nodePos = new Map<string, Pt>()
  const edges: { a: string; b: string; used: boolean }[] = []
  const adj = new Map<string, number[]>()

  const addAdj = (k: string, edgeIdx: number) => {
    const list = adj.get(k)
    if (list) list.push(edgeIdx)
    else adj.set(k, [edgeIdx])
  }

  for (const [a, b] of segments) {
    const ka = snapKey(a, snapPx)
    const kb = snapKey(b, snapPx)
    if (ka === kb) continue
    if (!nodePos.has(ka)) nodePos.set(ka, [a[0], a[1]])
    if (!nodePos.has(kb)) nodePos.set(kb, [b[0], b[1]])
    const idx = edges.length
    edges.push({ a: ka, b: kb, used: false })
    addAdj(ka, idx)
    addAdj(kb, idx)
  }

  const pickNextEdge = (curr: string, prev: string | null): number => {
    const candidates = (adj.get(curr) ?? []).filter((idx) => !edges[idx].used)
    if (candidates.length === 0) return -1
    if (candidates.length === 1 || prev === null) return candidates[0]

    const inDir = unitVec(nodePos.get(prev)!, nodePos.get(curr)!)
    let bestIdx = candidates[0]
    let bestDot = -2
    for (const idx of candidates) {
      const e = edges[idx]
      const next = e.a === curr ? e.b : e.a
      const outDir = unitVec(nodePos.get(curr)!, nodePos.get(next)!)
      const dot = inDir[0] * outDir[0] + inDir[1] * outDir[1]
      if (dot > bestDot) {
        bestDot = dot
        bestIdx = idx
      }
    }
    return bestIdx
  }

  const walkFrom = (startEdge: number): Pt[] => {
    edges[startEdge].used = true
    const chain: string[] = [edges[startEdge].a, edges[startEdge].b]

    // Extend forward from tail
    for (;;) {
      const curr = chain[chain.length - 1]
      const prev = chain[chain.length - 2]
      const nextIdx = pickNextEdge(curr, prev)
      if (nextIdx === -1) break
      edges[nextIdx].used = true
      const e = edges[nextIdx]
      const nextNode = e.a === curr ? e.b : e.a
      chain.push(nextNode)
      if (nextNode === chain[0]) break
    }

    // Extend backward from head (unless already closed)
    if (chain[0] !== chain[chain.length - 1]) {
      for (;;) {
        const curr = chain[0]
        const prev = chain[1]
        const nextIdx = pickNextEdge(curr, prev)
        if (nextIdx === -1) break
        edges[nextIdx].used = true
        const e = edges[nextIdx]
        const nextNode = e.a === curr ? e.b : e.a
        chain.unshift(nextNode)
        if (nextNode === chain[chain.length - 1]) break
      }
    }

    return chain.map((k) => nodePos.get(k)!)
  }

  // Prefer starting at degree-1 endpoints so open streets assemble cleanly end-to-end.
  const out: Pt[][] = []
  for (const [node, list] of adj.entries()) {
    if (list.length === 1 && !edges[list[0]].used) {
      const pts = walkFrom(list[0])
      if (polylineLength(pts) >= minLengthPx) out.push(pts)
    }
    void node
  }
  for (let i = 0; i < edges.length; i++) {
    if (!edges[i].used) {
      const pts = walkFrom(i)
      if (polylineLength(pts) >= minLengthPx) out.push(pts)
    }
  }
  return out
}

function pointToSegmentDistSq(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const lenSq = dx * dx + dy * dy
  if (lenSq === 0) return (p[0] - a[0]) ** 2 + (p[1] - a[1]) ** 2
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq))
  const cx = a[0] + t * dx
  const cy = a[1] + t * dy
  return (p[0] - cx) ** 2 + (p[1] - cy) ** 2
}

export function subtractNamedSegments(
  allSegments: Seg[],
  namedPolylines: Pt[][],
  tolerancePx = 1.5,
): Seg[] {
  if (namedPolylines.length === 0 || allSegments.length === 0) return allSegments
  const namedSegs: Seg[] = []
  for (const poly of namedPolylines) {
    for (let i = 1; i < poly.length; i++) {
      namedSegs.push([poly[i - 1], poly[i]])
    }
  }
  if (namedSegs.length === 0) return allSegments

  const cellSize = Math.max(32, tolerancePx * 8)
  const grid = new Map<string, number[]>()
  const insertCell = (cx: number, cy: number, idx: number) => {
    const key = `${cx},${cy}`
    const list = grid.get(key)
    if (list) {
      if (list[list.length - 1] !== idx) list.push(idx)
    } else {
      grid.set(key, [idx])
    }
  }

  // Step along each named segment in O(L / cellSize) instead of filling the full AABB
  // (a long diagonal highway in a 16K export would otherwise allocate millions of cells).
  namedSegs.forEach(([a, b], idx) => {
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const steps = Math.max(1, Math.ceil((Math.hypot(dx, dy) / cellSize) * 2))
    let prevCx = Number.NaN
    let prevCy = Number.NaN
    for (let s = 0; s <= steps; s++) {
      const t = s / steps
      const cx = Math.floor((a[0] + dx * t) / cellSize)
      const cy = Math.floor((a[1] + dy * t) / cellSize)
      if (cx === prevCx && cy === prevCy) continue
      prevCx = cx
      prevCy = cy
      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          insertCell(cx + ox, cy + oy, idx)
        }
      }
    }
  })

  const tolSq = tolerancePx * tolerancePx
  const isNearNamed = (p: Pt): boolean => {
    const cx = Math.floor(p[0] / cellSize)
    const cy = Math.floor(p[1] / cellSize)
    const candidates = grid.get(`${cx},${cy}`)
    if (!candidates) return false
    for (const idx of candidates) {
      const [a, b] = namedSegs[idx]
      if (pointToSegmentDistSq(p, a, b) <= tolSq) return true
    }
    return false
  }

  return allSegments.filter(([a, b]) => !(isNearNamed(a) && isNearNamed(b)))
}

export function simplifyPolyline(points: Pt[], tolerancePx = 0.25): Pt[] {
  if (points.length <= 2) return points
  const tolSq = tolerancePx * tolerancePx
  const keep = new Uint8Array(points.length)
  keep[0] = 1
  keep[points.length - 1] = 1

  const stack: [number, number][] = [[0, points.length - 1]]
  while (stack.length > 0) {
    const [first, last] = stack.pop()!
    let maxDistSq = -1
    let maxIdx = -1
    const a = points[first]
    const b = points[last]
    for (let i = first + 1; i < last; i++) {
      const d = pointToSegmentDistSq(points[i], a, b)
      if (d > maxDistSq) {
        maxDistSq = d
        maxIdx = i
      }
    }
    if (maxDistSq > tolSq && maxIdx !== -1) {
      keep[maxIdx] = 1
      stack.push([first, maxIdx], [maxIdx, last])
    }
  }

  const out: Pt[] = []
  for (let i = 0; i < points.length; i++) {
    if (keep[i]) out.push(points[i])
  }
  return out
}

export function orientAndNormalizeStretches(
  groups: { name: string; paths: Pt[][] }[],
  origin: Pt,
): { name: string; stretches: { k: number; vertices: Pt[] }[] }[] {
  const oriented = groups.map((group) => ({
    name: group.name,
    stretches: group.paths
      .filter((pts) => pts.length >= 2)
      .map((pts) => {
        const dStart = Math.hypot(pts[0][0] - origin[0], pts[0][1] - origin[1])
        const last = pts[pts.length - 1]
        const dEnd = Math.hypot(last[0] - origin[0], last[1] - origin[1])
        const vertices = dEnd < dStart ? [...pts].reverse() : pts
        const dist = Math.min(dStart, dEnd)
        return { dist, vertices }
      }),
  }))

  let maxDist = 0
  for (const g of oriented) {
    for (const s of g.stretches) {
      if (s.dist > maxDist) maxDist = s.dist
    }
  }

  return oriented.map((g) => ({
    name: g.name,
    stretches: g.stretches.map((s) => ({
      k: maxDist > 0 ? Math.round((s.dist / maxDist) * 10000) / 10000 : 0,
      vertices: s.vertices,
    })),
  }))
}
