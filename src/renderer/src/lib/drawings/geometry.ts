import { lngLatToWorldPx, worldPxToLngLat } from '../chunkPlan'
import { flattenPath } from './curves'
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

/** Rotate a ring around a center in zoom-0 world pixels; positive degrees turn clockwise on a north-up map. */
export function rotateRing(ring: LngLat[], center: LngLat, degrees: number): LngLat[] {
  if (!degrees) return ring
  const c = lngLatToWorldPx(center[0], center[1], 0)
  const cos = Math.cos(degrees * DEG)
  const sin = Math.sin(degrees * DEG)
  return ring.map(([lng, lat]) => {
    const p = lngLatToWorldPx(lng, lat, 0)
    const dx = p.x - c.x
    const dy = p.y - c.y
    const out = worldPxToLngLat(c.x + dx * cos - dy * sin, c.y + dx * sin + dy * cos, 0)
    return [out.lng, out.lat]
  })
}

export function areaRing(drawing: Drawing): LngLat[] {
  switch (drawing.kind) {
    case 'polygon':
      return drawnPoints(drawing)
    case 'rectangle': {
      const [a, b] = drawing.corners
      return rotateRing(rectangleRing(drawing.corners), [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], drawing.rotation ?? 0)
    }
    case 'circle':
      return rotateRing(circleRing(drawing.center, drawing.radiiM), drawing.center, drawing.rotation ?? 0)
    default:
      return []
  }
}

/** The polyline a line, curved text or polygon is drawn along (a polygon ends on its first point again). */
export function drawnPoints(drawing: Drawing): LngLat[] {
  switch (drawing.kind) {
    case 'line':
    case 'curvedText':
      return flattenPath(drawing.points, drawing.curves, false)
    case 'polygon':
      return flattenPath(drawing.points, drawing.curves, true)
    case 'route':
      return drawing.path
    default:
      return []
  }
}

function drawingPoints(drawing: Drawing): LngLat[] {
  switch (drawing.kind) {
    case 'text':
      return [drawing.at]
    case 'pin':
      if (drawing.style.marker?.design === 'spotlight') {
        return circleRing(drawing.at, [drawing.style.marker.radiusM, drawing.style.marker.radiusM], 128)
      }
      return [drawing.at]
    case 'line':
    case 'curvedText':
      return drawnPoints(drawing)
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
