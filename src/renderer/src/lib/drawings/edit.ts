import type { Drawing, LngLat } from './model'

const shift = ([lng, lat]: LngLat, dLng: number, dLat: number): LngLat => [lng + dLng, lat + dLat]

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
      return { ...drawing, points: drawing.points.map(move) }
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

function withVertices(drawing: Drawing, vertices: LngLat[]): Drawing {
  if (drawing.kind === 'line' || drawing.kind === 'polygon' || drawing.kind === 'curvedText') return { ...drawing, points: vertices }
  if (drawing.kind === 'route') return { ...drawing, stops: vertices }
  return drawing
}

export function moveVertex(drawing: Drawing, index: number, point: LngLat): Drawing {
  const vertices = [...vertexList(drawing)]
  vertices[index] = point
  return withVertices(drawing, vertices)
}

export function insertVertex(drawing: Drawing, afterIndex: number, point: LngLat): Drawing {
  const vertices = [...vertexList(drawing)]
  vertices.splice(afterIndex + 1, 0, point)
  return withVertices(drawing, vertices)
}

/** Null when removing would leave too few points (2 for lines and routes, 3 for polygons). */
export function removeVertex(drawing: Drawing, index: number): Drawing | null {
  const vertices = vertexList(drawing)
  const minimum = drawing.kind === 'polygon' ? 3 : 2
  if (vertices.length <= minimum) return null
  return withVertices(drawing, vertices.filter((_, i) => i !== index))
}
