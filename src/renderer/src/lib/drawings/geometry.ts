import type { Drawing, LngLat } from './model'

const EARTH_RADIUS_M = 6_371_008.8
const DEG = Math.PI / 180

export function haversineM(a: LngLat, b: LngLat): number {
  const dLat = (b[1] - a[1]) * DEG
  const dLng = (b[0] - a[0]) * DEG
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * DEG) * Math.cos(b[1] * DEG) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** Metres per degree of longitude and latitude at a latitude. */
export function metresPerDegree(lat: number): [number, number] {
  const perLat = EARTH_RADIUS_M * DEG
  return [perLat * Math.cos(lat * DEG), perLat]
}

/** Closed ring (first point repeated last) around a center, radii in metres along x then y. */
export function circleRing(center: LngLat, radiiM: [number, number], segments = 64): LngLat[] {
  const [mx, my] = metresPerDegree(center[1])
  const ring: LngLat[] = []
  for (let i = 0; i < segments; i++) {
    const angle = (i / segments) * 2 * Math.PI
    ring.push([
      center[0] + (radiiM[0] * Math.cos(angle)) / mx,
      center[1] + (radiiM[1] * Math.sin(angle)) / my,
    ])
  }
  ring.push(ring[0])
  return ring
}

/** Closed ring from two opposite corners: north-west, north-east, south-east, south-west. */
export function rectangleRing(corners: [LngLat, LngLat]): LngLat[] {
  const west = Math.min(corners[0][0], corners[1][0])
  const east = Math.max(corners[0][0], corners[1][0])
  const south = Math.min(corners[0][1], corners[1][1])
  const north = Math.max(corners[0][1], corners[1][1])
  return [[west, north], [east, north], [east, south], [west, south], [west, north]]
}

export function areaRing(drawing: Drawing): LngLat[] {
  switch (drawing.kind) {
    case 'polygon':
      return [...drawing.points, drawing.points[0]]
    case 'rectangle':
      return rectangleRing(drawing.corners)
    case 'circle':
      return circleRing(drawing.center, drawing.radiiM)
    default:
      return []
  }
}

function drawingPoints(drawing: Drawing): LngLat[] {
  switch (drawing.kind) {
    case 'text':
    case 'pin':
      return [drawing.at]
    case 'line':
    case 'curvedText':
      return drawing.points
    case 'route':
      return [...drawing.path, ...drawing.stops]
    default:
      return areaRing(drawing)
  }
}

/** [west, south, east, north] */
export function drawingBounds(drawing: Drawing): [number, number, number, number] {
  let west = Infinity
  let south = Infinity
  let east = -Infinity
  let north = -Infinity
  for (const [lng, lat] of drawingPoints(drawing)) {
    west = Math.min(west, lng)
    east = Math.max(east, lng)
    south = Math.min(south, lat)
    north = Math.max(north, lat)
  }
  return [west, south, east, north]
}
