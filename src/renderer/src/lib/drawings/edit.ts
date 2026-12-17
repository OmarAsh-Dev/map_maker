import { smoothCurves, splitSegment } from './curves'
import type { CurveHandles, Drawing, LngLat, PointCurves } from './model'

const shift = ([lng, lat]: LngLat, dLng: number, dLat: number): LngLat => [lng + dLng, lat + dLat]

function shiftCurve(curve: CurveHandles | null, dLng: number, dLat: number): CurveHandles | null {
  return curve && { in: shift(curve.in, dLng, dLat), out: shift(curve.out, dLng, dLat) }
}

/** Moves a whole drawing; routes keep their path and legs (no re-routing). */
export function translateDrawing(drawing: Drawing, dLng: number, dLat: number): Drawing {
  const move = (p: LngLat) => shift(p, dLng, dLat)
  switch (drawing.kind) {
    case 'text':
    case 'pin':
      return { ...drawing, at: move(drawing.at) }
    case 'line':
    case 'polygon':
    case 'curvedText':
      return {
        ...drawing,
        points: drawing.points.map(move),
        ...(drawing.curves && { curves: drawing.curves.map((c) => shiftCurve(c, dLng, dLat)) }),
      }
    case 'rectangle':
      return { ...drawing, corners: [move(drawing.corners[0]), move(drawing.corners[1])] }
    case 'circle':
      return { ...drawing, center: move(drawing.center) }
    case 'route':
      return { ...drawing, stops: drawing.stops.map(move), path: drawing.path.map(move) }
  }
}

/** The points a user drags one by one: line and polygon vertices, route stops. */
export function vertexList(drawing: Drawing): LngLat[] {
  if (drawing.kind === 'line' || drawing.kind === 'polygon' || drawing.kind === 'curvedText') return drawing.points
  if (drawing.kind === 'route') return drawing.stops
  return []
}

function withVertices(drawing: Drawing, vertices: LngLat[], curves?: PointCurves): Drawing {
  if (drawing.kind === 'line' || drawing.kind === 'polygon' || drawing.kind === 'curvedText') {
    return { ...drawing, points: vertices, ...(curves && { curves }) }
  }
  if (drawing.kind === 'route') return { ...drawing, stops: vertices }
  return drawing
}

function curvesOf(drawing: Drawing): PointCurves | undefined {
  return drawing.kind === 'line' || drawing.kind === 'polygon' || drawing.kind === 'curvedText' ? drawing.curves : undefined
}

export function moveVertex(drawing: Drawing, index: number, point: LngLat): Drawing {
  const vertices = [...vertexList(drawing)]
  const old = vertices[index]
  vertices[index] = point
  const curves = curvesOf(drawing)?.map((c, i) => (i === index ? shiftCurve(c, point[0] - old[0], point[1] - old[1]) : c))
  return withVertices(drawing, vertices, curves)
}

export function insertVertex(drawing: Drawing, afterIndex: number, point: LngLat): Drawing {
  const vertices = [...vertexList(drawing)]
  vertices.splice(afterIndex + 1, 0, point)
  const curves = curvesOf(drawing) && [...curvesOf(drawing)!]
  curves?.splice(afterIndex + 1, 0, null)
  return withVertices(drawing, vertices, curves)
}

/** Adds a point on the segment after `afterIndex`, keeping the curve's shape. Only for lines, areas and curved text. */
export function insertOnSegment(drawing: Drawing, afterIndex: number): Drawing {
  if (drawing.kind !== 'line' && drawing.kind !== 'polygon' && drawing.kind !== 'curvedText') return drawing
  const { points, curves } = splitSegment(drawing.points, drawing.curves, drawing.kind === 'polygon', afterIndex)
  return { ...drawing, points, curves }
}

/** Sets (or clears, with null) the handles of one point. Only for lines, areas and curved text. */
export function setPointCurve(drawing: Drawing, index: number, curve: CurveHandles | null): Drawing {
  if (drawing.kind !== 'line' && drawing.kind !== 'polygon' && drawing.kind !== 'curvedText') return drawing
  const curves: PointCurves = drawing.points.map((_, i) => drawing.curves?.[i] ?? null)
  curves[index] = curve
  return { ...drawing, curves }
}

/** Null when removing would leave too few points (2 for lines and routes, 3 for polygons). */
export function removeVertex(drawing: Drawing, index: number): Drawing | null {
  const vertices = vertexList(drawing)
  const minimum = drawing.kind === 'polygon' ? 3 : 2
  if (vertices.length <= minimum) return null
  return withVertices(drawing, vertices.filter((_, i) => i !== index), curvesOf(drawing)?.filter((_, i) => i !== index))
}

/** Smooth handles through every point of a line, area or curved text; other kinds are returned unchanged. */
export function smoothDrawing(drawing: Drawing): Drawing {
  if (drawing.kind !== 'line' && drawing.kind !== 'polygon' && drawing.kind !== 'curvedText') return drawing
  return { ...drawing, curves: smoothCurves(drawing.points, drawing.kind === 'polygon') }
}

/** Turns a corner point smooth (with the handles Smooth would give it) or a smooth point back into a corner. */
export function toggleCorner(drawing: Drawing, index: number): Drawing {
  if (drawing.kind !== 'line' && drawing.kind !== 'polygon' && drawing.kind !== 'curvedText') return drawing
  if (drawing.curves?.[index]) return setPointCurve(drawing, index, null)
  return setPointCurve(drawing, index, smoothCurves(drawing.points, drawing.kind === 'polygon')[index])
}
