import type { AeBezierPath } from '../../../../main/export/aeTypes'

type Pt = [number, number]

const NUM_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/
const CMD_RE = /^[MmLlHhVvCcSsQqTtAaZz]/

function round4(n: number): number {
  return Math.round(n * 10000) / 10000
}

function vecAngle(ux: number, uy: number, vx: number, vy: number): number {
  const dot = ux * vx + uy * vy
  const len = Math.hypot(ux, uy) * Math.hypot(vx, vy)
  if (len === 0) return 0
  const cos = Math.max(-1, Math.min(1, dot / len))
  const sign = ux * vy - uy * vx < 0 ? -1 : 1
  return sign * Math.acos(cos)
}

function arcToCubicSegments(
  x1: number,
  y1: number,
  rxIn: number,
  ryIn: number,
  phiDeg: number,
  largeArc: number,
  sweep: number,
  x2: number,
  y2: number,
): Array<{ outT: Pt; inT: Pt; end: Pt }> {
  if (x1 === x2 && y1 === y2) return []
  let rx = Math.abs(rxIn)
  let ry = Math.abs(ryIn)
  if (rx === 0 || ry === 0) {
    return [{ outT: [0, 0], inT: [0, 0], end: [x2, y2] }]
  }

  const phi = (phiDeg * Math.PI) / 180
  const cosPhi = Math.cos(phi)
  const sinPhi = Math.sin(phi)

  const dx2 = (x1 - x2) / 2
  const dy2 = (y1 - y2) / 2
  const x1p = cosPhi * dx2 + sinPhi * dy2
  const y1p = -sinPhi * dx2 + cosPhi * dy2

  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry)
  if (lambda > 1) {
    const s = Math.sqrt(lambda)
    rx *= s
    ry *= s
  }

  const rxSq = rx * rx
  const rySq = ry * ry
  const x1pSq = x1p * x1p
  const y1pSq = y1p * y1p
  const num = Math.max(0, rxSq * rySq - rxSq * y1pSq - rySq * x1pSq)
  const den = rxSq * y1pSq + rySq * x1pSq
  const root = den === 0 ? 0 : Math.sqrt(num / den) * (largeArc === sweep ? -1 : 1)
  const cxp = root * ((rx * y1p) / ry)
  const cyp = root * (-(ry * x1p) / rx)

  const cx = cosPhi * cxp - sinPhi * cyp + (x1 + x2) / 2
  const cy = sinPhi * cxp + cosPhi * cyp + (y1 + y2) / 2

  const ux = (x1p - cxp) / rx
  const uy = (y1p - cyp) / ry
  const vx = (-x1p - cxp) / rx
  const vy = (-y1p - cyp) / ry

  const theta1 = vecAngle(1, 0, ux, uy)
  let dTheta = vecAngle(ux, uy, vx, vy)
  if (sweep === 0 && dTheta > 0) dTheta -= 2 * Math.PI
  if (sweep === 1 && dTheta < 0) dTheta += 2 * Math.PI

  const segs = Math.max(1, Math.ceil(Math.abs(dTheta) / (Math.PI / 2)))
  const step = dTheta / segs
  const alpha = (4 / 3) * Math.tan(step / 4)

  const toEllipseVec = (ex: number, ey: number): Pt => [
    cosPhi * (rx * ex) - sinPhi * (ry * ey),
    sinPhi * (rx * ex) + cosPhi * (ry * ey),
  ]

  const out: Array<{ outT: Pt; inT: Pt; end: Pt }> = []
  for (let i = 0; i < segs; i++) {
    const t1 = theta1 + i * step
    const t2 = t1 + step
    const outT = toEllipseVec(-alpha * Math.sin(t1), alpha * Math.cos(t1))
    const inT = toEllipseVec(alpha * Math.sin(t2), -alpha * Math.cos(t2))
    const pRel = toEllipseVec(Math.cos(t2), Math.sin(t2))
    const end: Pt = i === segs - 1 ? [x2, y2] : [cx + pRel[0], cy + pRel[1]]
    out.push({ outT, inT, end })
  }
  return out
}

export function svgPathToBeziers(
  d: string,
  opts: { scale?: number; offset?: Pt } = {},
): AeBezierPath[] {
  const scale = opts.scale ?? 1
  const offset = opts.offset ?? [0, 0]

  let pos = 0
  const len = d.length
  const skipSep = () => {
    while (pos < len) {
      const ch = d[pos]
      if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === ',') pos++
      else break
    }
  }
  const hasMoreNumbers = (): boolean => {
    skipSep()
    return pos < len && NUM_RE.test(d.slice(pos))
  }
  const readNum = (): number => {
    skipSep()
    const m = NUM_RE.exec(d.slice(pos))
    if (!m) throw new Error(`Invalid SVG path number at index ${pos} in "${d}"`)
    pos += m[0].length
    return Number(m[0])
  }
  const readFlag = (): number => {
    skipSep()
    const ch = d[pos]
    if (ch !== '0' && ch !== '1') {
      throw new Error(`Invalid SVG arc flag at index ${pos} in "${d}"`)
    }
    pos++
    return ch === '1' ? 1 : 0
  }

  interface RawSubpath {
    vertices: Pt[]
    inTangents: Pt[]
    outTangents: Pt[]
    closed: boolean
  }

  const subpaths: RawSubpath[] = []
  let curr: RawSubpath | null = null
  let cx = 0
  let cy = 0
  let sx = 0
  let sy = 0
  let lastCmd = ''
  let lastCubicC2: Pt | null = null
  let lastQuadQ: Pt | null = null

  const startSubpath = (x: number, y: number) => {
    curr = {
      vertices: [[x, y]],
      inTangents: [[0, 0]],
      outTangents: [[0, 0]],
      closed: false,
    }
    subpaths.push(curr)
    cx = x
    cy = y
    sx = x
    sy = y
  }

  const ensureSubpath = () => {
    if (!curr) startSubpath(cx, cy)
    return curr!
  }

  const appendSegment = (x: number, y: number, outT: Pt = [0, 0], inT: Pt = [0, 0]) => {
    const sp = ensureSubpath()
    const lastIdx = sp.vertices.length - 1
    sp.outTangents[lastIdx] = outT
    sp.vertices.push([x, y])
    sp.inTangents.push(inT)
    sp.outTangents.push([0, 0])
    cx = x
    cy = y
  }

  while (pos < len) {
    skipSep()
    if (pos >= len) break
    let cmdMatch = CMD_RE.exec(d.slice(pos))
    let cmd: string
    if (cmdMatch) {
      cmd = cmdMatch[0]
      pos += 1
    } else if (lastCmd) {
      if (lastCmd === 'Z' || lastCmd === 'z') {
        throw new Error(`Unexpected SVG path token after Z at index ${pos} in "${d}"`)
      }
      cmd = lastCmd === 'M' ? 'L' : lastCmd === 'm' ? 'l' : lastCmd
    } else {
      throw new Error(`Unexpected SVG path token at index ${pos} in "${d}"`)
    }

    const rel = cmd >= 'a' && cmd <= 'z'
    const upper = cmd.toUpperCase()

    if (upper === 'Z') {
      const sp = curr as RawSubpath | null
      if (sp && sp.vertices.length >= 2) {
        const lastIdx = sp.vertices.length - 1
        const [lx, ly] = sp.vertices[lastIdx]
        const [fx, fy] = sp.vertices[0]
        if (Math.hypot(lx - fx, ly - fy) < 1e-4) {
          sp.inTangents[0] = sp.inTangents[lastIdx]
          sp.vertices.pop()
          sp.inTangents.pop()
          sp.outTangents.pop()
        }
        sp.closed = true
      } else if (sp) {
        sp.closed = true
      }
      cx = sx
      cy = sy
      lastCubicC2 = null
      lastQuadQ = null
      lastCmd = cmd
      continue
    }

    let firstPair = true
    do {
      const wasFirst = firstPair
      const activeCmd = wasFirst ? upper : upper === 'M' ? 'L' : upper
      firstPair = false

      if (activeCmd === 'M') {
        const x = readNum() + (rel ? cx : 0)
        const y = readNum() + (rel ? cy : 0)
        startSubpath(x, y)
        lastCubicC2 = null
        lastQuadQ = null
      } else if (activeCmd === 'L') {
        const x = readNum() + (rel ? cx : 0)
        const y = readNum() + (rel ? cy : 0)
        appendSegment(x, y)
        lastCubicC2 = null
        lastQuadQ = null
      } else if (activeCmd === 'H') {
        const x = readNum() + (rel ? cx : 0)
        appendSegment(x, cy)
        lastCubicC2 = null
        lastQuadQ = null
      } else if (activeCmd === 'V') {
        const y = readNum() + (rel ? cy : 0)
        appendSegment(cx, y)
        lastCubicC2 = null
        lastQuadQ = null
      } else if (activeCmd === 'C') {
        const x1 = readNum() + (rel ? cx : 0)
        const y1 = readNum() + (rel ? cy : 0)
        const x2 = readNum() + (rel ? cx : 0)
        const y2 = readNum() + (rel ? cy : 0)
        const x = readNum() + (rel ? cx : 0)
        const y = readNum() + (rel ? cy : 0)
        appendSegment(x, y, [x1 - cx, y1 - cy], [x2 - x, y2 - y])
        lastCubicC2 = [x2, y2]
        lastQuadQ = null
      } else if (activeCmd === 'S') {
        const prevC: Pt | null = lastCmd === 'C' || lastCmd === 'c' || lastCmd === 'S' || lastCmd === 's' ? lastCubicC2 : null
        const x1 = prevC ? 2 * cx - prevC[0] : cx
        const y1 = prevC ? 2 * cy - prevC[1] : cy
        const x2 = readNum() + (rel ? cx : 0)
        const y2 = readNum() + (rel ? cy : 0)
        const x = readNum() + (rel ? cx : 0)
        const y = readNum() + (rel ? cy : 0)
        appendSegment(x, y, [x1 - cx, y1 - cy], [x2 - x, y2 - y])
        lastCubicC2 = [x2, y2]
        lastQuadQ = null
      } else if (activeCmd === 'Q') {
        const qx = readNum() + (rel ? cx : 0)
        const qy = readNum() + (rel ? cy : 0)
        const x = readNum() + (rel ? cx : 0)
        const y = readNum() + (rel ? cy : 0)
        appendSegment(x, y, [(2 / 3) * (qx - cx), (2 / 3) * (qy - cy)], [(2 / 3) * (qx - x), (2 / 3) * (qy - y)])
        lastQuadQ = [qx, qy]
        lastCubicC2 = null
      } else if (activeCmd === 'T') {
        const prevQ: Pt | null = lastCmd === 'Q' || lastCmd === 'q' || lastCmd === 'T' || lastCmd === 't' ? lastQuadQ : null
        const qx: number = prevQ ? 2 * cx - prevQ[0] : cx
        const qy: number = prevQ ? 2 * cy - prevQ[1] : cy
        const x = readNum() + (rel ? cx : 0)
        const y = readNum() + (rel ? cy : 0)
        appendSegment(x, y, [(2 / 3) * (qx - cx), (2 / 3) * (qy - cy)], [(2 / 3) * (qx - x), (2 / 3) * (qy - y)])
        lastQuadQ = [qx, qy]
        lastCubicC2 = null
      } else if (activeCmd === 'A') {
        const rx = readNum()
        const ry = readNum()
        const phi = readNum()
        const largeArc = readFlag()
        const sweep = readFlag()
        const x = readNum() + (rel ? cx : 0)
        const y = readNum() + (rel ? cy : 0)
        const segs = arcToCubicSegments(cx, cy, rx, ry, phi, largeArc, sweep, x, y)
        for (const seg of segs) {
          appendSegment(seg.end[0], seg.end[1], seg.outT, seg.inT)
        }
        lastCubicC2 = null
        lastQuadQ = null
      }

      lastCmd = wasFirst ? cmd : upper === 'M' ? (rel ? 'l' : 'L') : cmd
    } while (hasMoreNumbers())
  }

  return subpaths
    .filter((sp) => sp.vertices.length >= 2)
    .map((sp) => ({
      vertices: sp.vertices.map(([vx, vy]): Pt => [round4(offset[0] + vx * scale), round4(offset[1] + vy * scale)]),
      inTangents: sp.inTangents.map(([ix, iy]): Pt => [round4(ix * scale), round4(iy * scale)]),
      outTangents: sp.outTangents.map(([ox, oy]): Pt => [round4(ox * scale), round4(oy * scale)]),
      closed: sp.closed,
    }))
}
